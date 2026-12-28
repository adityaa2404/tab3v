import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { alice, bob, createTestDatabase } from './fixture.mjs';
import { google } from '../../supabase/functions/google-connect/google.mjs';

test('Google consent, private storage, live lists and disconnect through the shipped RPC', async t => {
  const db = await createTestDatabase();
  t.after(() => db.close());
  for (const owner of [alice, bob]) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
    await db.query('select public.studydeck_initialize_owner()');
  }
  const config = {
    encryptionKey: randomBytes(32).toString('hex'), clientId: 'test-client', clientSecret: 'test-secret',
    redirect: 'http://127.0.0.1:3000/integrations/google/callback',
  };
  const binding = randomBytes(32).toString('base64url');
  const scope = {
    calendar: 'https://www.googleapis.com/auth/calendar.events.readonly',
    drive: 'https://www.googleapis.com/auth/drive.file',
    tasks: 'https://www.googleapis.com/auth/tasks.readonly',
  };
  let challenge, selected, revoked, created, missingScope;
  async function send(url, options) {
    if (url.endsWith('/token')) {
      const form = options.body;
      assert.equal(form.get('client_secret'), config.clientSecret);
      if (form.has('code')) {
        assert.equal(form.get('redirect_uri'), config.redirect);
        assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), challenge);
        return Response.json({ scope: missingScope ? 'openid' : 'openid ' + scope[selected],
          access_token: 'short-lived', refresh_token: 'private-refresh' });
      }
      assert.equal(form.get('refresh_token'), 'private-refresh');
      return revoked ? Response.json({ error: 'invalid_grant' }, { status: 400 }) :
        Response.json({ scope: scope[selected], access_token: 'short-lived' });
    }
    assert.equal(options.headers.Authorization, 'Bearer short-lived');
    if (url.endsWith('/userinfo')) return Response.json({ sub: 'test-account' });
    if (url.includes('/calendar/')) {
      assert.match(url, /primary\/events/);
      assert.equal(new URL(url).searchParams.get('singleEvents'), 'true');
      return Response.json({ items: [{ summary: '<Test>', start: { date: '2026-12-28' }, end: { date: '2026-12-29' } }] });
    }
    if (url.startsWith('https://tasks.googleapis.com/')) {
      assert.equal(options.method, undefined);
      if (url.includes('/users/@me/lists')) return Response.json({ items: [{ id: 'study/list', title: 'School' }] });
      assert.match(url, /lists\/study%2Flist\/tasks/);
      assert.equal(new URL(url).searchParams.get('showHidden'), 'true');
      return Response.json({ items: [
        { title: 'Last week', status: 'completed' },
        { title: 'Revise', status: 'needsAction', due: '2026-12-30T00:00:00Z', notes: 'Private notes' },
      ] });
    }
    if (url.includes('generateIds')) return Response.json({ ids: ['drive-file-id'] });
    if (options.method === 'POST') {
      created = JSON.parse(options.body);
      return Response.json({ id: created.id });
    }
    return Response.json({ files: [created] });
  }
  const rpc = async args => (await db.query('select public.studydeck_google($1,$2,$3,$4) as result',
    [args.p_owner, args.p_action, args.p_provider, JSON.stringify(args.p_data)])).rows[0].result;
  const run = (action, fields = {}) => google({ action, owner: alice, provider: selected, binding,
    redirect: config.redirect, ...fields }, config, rpc, send);
  await db.exec('set role authenticated');
  await assert.rejects(run('status'), /permission denied/);
  await db.exec('set role service_role');
  for (selected of ['calendar', 'tasks', 'drive']) {
    const begin = await run('begin');
    const query = new URL(begin.url).searchParams;
    assert.equal(query.get('scope'), 'openid ' + scope[selected]);
    assert.equal(query.get('access_type'), 'offline');
    challenge = query.get('code_challenge');
    const callback = { state: query.get('state'), code: 'test-code' };
    assert.equal((await run('finish', { ...callback, owner: bob })).status, 'expired');
    assert.equal((await run('finish', { ...callback, binding: 'another-browser' })).status, 'expired');
    assert.equal((await run('finish', callback)).status, 'connected');
    assert.equal((await run('finish', callback)).status, 'expired');
    assert.equal((await run('status', { owner: bob })).connections[selected], undefined);
    const stored = await rpc({ p_owner: alice, p_provider: selected, p_action: 'get', p_data: {} });
    assert.ok(!Buffer.from(stored.token, 'hex').toString().includes('private-refresh'));
    if (selected === 'calendar') {
      assert.equal((await run('list', { from: 0, to: 43 * 86400000 })).status, 'invalid');
      const events = await run('list', { from: 0, to: 86400000 });
      assert.equal(events.items[0].name, '<Test>');
      assert.equal(events.items[0].allDay, true);
    } else if (selected === 'tasks') {
      assert.deepEqual((await run('list')).items, [
        { name: 'Revise', list: 'School', due: '2026-12-30', completed: false },
        { name: 'Last week', list: 'School', due: '', completed: true },
      ]);
      assert.equal((await run('create')).status, 'invalid');
    } else {
      const { id } = await run('list', { reserveId: true });
      assert.equal((await run('create', { id, name: 'notes.txt' })).status, 'created');
      assert.equal((await run('list')).items[0].name, 'notes.txt');
    }
  }
  revoked = true;
  assert.equal((await run('list')).status, 'reauthorize');
  assert.deepEqual((await run('status')).connections, { drive: 'reauthorize', calendar: 'connected', tasks: 'connected' });
  await run('disconnect');
  assert.deepEqual((await run('status')).connections, { calendar: 'connected', tasks: 'connected' });
  missingScope = true;
  const denied = new URL((await run('begin')).url).searchParams;
  challenge = denied.get('code_challenge');
  assert.equal((await run('finish', { state: denied.get('state'), code: 'partial' })).status, 'reauthorize');
  assert.equal((await run('list')).status, 'disconnected');
});
