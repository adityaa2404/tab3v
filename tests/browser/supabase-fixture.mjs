import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { google } from '../../supabase/functions/google-connect/google.mjs';
import { alice, bob, createTestDatabase } from '../sql/fixture.mjs';

/* Loopback-only browser-test provider. Auth HTTP responses are fixtures;
   every device and owner operation executes the shipped PostgreSQL RPC. */
const db = await createTestDatabase();
const googleConfig = {
  redirect: 'http://127.0.0.1:3120/integrations/google/callback',
  clientId: 'browser-fixture', clientSecret: 'fixture-only', encryptionKey: randomBytes(32).toString('hex'),
};
async function googleRequest(url, options) {
  if (url.endsWith('/token')) {
    const provider = options.body.get('code') || options.body.get('refresh_token');
    const scopes = { calendar: 'calendar.events.readonly', drive: 'drive.file', tasks: 'tasks.readonly' };
    return Response.json({ access_token: provider, refresh_token: provider,
      scope: 'openid https://www.googleapis.com/auth/' + scopes[provider] });
  }
  if (url.endsWith('/userinfo')) return Response.json({ sub: 'browser-test' });
  if (url.includes('/users/@me/lists')) return Response.json({ items: [{ id: 'school', title: 'School' }] });
  if (url.startsWith('https://tasks.googleapis.com/')) {
    return Response.json({ items: [
      { title: 'Solve <problems>', status: 'needsAction', due: '2026-12-30T00:00:00Z' },
      { title: 'Set up revision list', status: 'completed' },
    ] });
  }
  if (url.includes('primary/events')) {
    const range = new URL(url).searchParams;
    const start = '2026-12-28T10:00:00+05:30';
    const end = '2026-12-28T11:00:00+05:30';
    const visible = Date.parse(end) > Date.parse(range.get('timeMin')) &&
      Date.parse(start) < Date.parse(range.get('timeMax'));
    return Response.json({ items: visible ? [{ summary: 'Study <event>', start: { dateTime: start },
      end: { dateTime: end } }] : [] });
  }
  return Response.json({ files: [{ name: 'Study guide.pdf', id: 'guide', modifiedTime: new Date().toISOString() }] });
}
const owners = {
  'alice@example.test': { id: alice, email: 'alice@example.test' },
  'bob@example.test': { id: bob, email: 'bob@example.test' },
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sessions = new Map();
const rpcs = {
  studydeck_initialize_owner: ['p_timezone'],
  studydeck_issue_pairing: ['p_code_hash', 'p_timezone'],
  studydeck_devices: [],
  studydeck_rename_device: ['p_device_id', 'p_label'],
  studydeck_revoke_device: ['p_device_id'],
  studydeck_pair_device: ['p_code_hash', 'p_token_hash', 'p_csrf_hash', 'p_label'],
  studydeck_device_bootstrap: ['p_token_hash'],
  studydeck_logout_device: ['p_token_hash', 'p_csrf_hash'],
};

function send(response, status, data) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(data === undefined ? '' : JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  const accessToken = request.headers.authorization?.replace(/^Bearer /, '');
  const user = sessions.get(accessToken);
  try {
    if (path === '/health') return send(response, 200, { ok: true });
    if (path === '/functions/v1/google-connect' && accessToken === 'loopback-google-browser-fixture-only') {
      const payload = await readJson(request);
      const result = await google(payload, googleConfig, async args => {
        const query = await db.query('select public.studydeck_google($1,$2,$3,$4) as result',
          [args.p_owner, args.p_action, args.p_provider, JSON.stringify(args.p_data)]);
        return query.rows[0].result;
      }, googleRequest);
      return send(response, 200, result);
    }
    if (path === '/auth/v1/token' && request.method === 'POST') {
      const attempt = await readJson(request);
      const account = Object.hasOwn(owners, attempt.email) && owners[attempt.email];
      if (!account || attempt.password !== 'fixture-device-test') {
        return send(response, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      const expires_at = Math.floor(Date.now() / 1000) + 3600;
      const identity = { ...account, aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {} };
      const token = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
        sub: account.id, role: 'authenticated', exp: expires_at,
      }) + '.' + Buffer.from('test-only-auth-signature').toString('base64url');
      sessions.set(token, identity);
      return send(response, 200, {
        access_token: token, refresh_token: account.id, expires_at, expires_in: 3600, token_type: 'bearer', user: identity,
      });
    }
    if (path === '/auth/v1/user') {
      return user ? send(response, 200, user) : send(response, 401, { error_code: 'bad_jwt', msg: 'Invalid login' });
    }
    if (path === '/auth/v1/logout') {
      sessions.delete(accessToken);
      return send(response, 204);
    }
    if (request.method !== 'POST' || !path.startsWith('/rest/v1/rpc/')) return send(response, 404, {});
    const functionName = path.slice('/rest/v1/rpc/'.length);
    if (!Object.hasOwn(rpcs, functionName)) return send(response, 404, {});
    const args = await readJson(request);
    const params = rpcs[functionName].map((name) => args[name]);
    const role = accessToken === 'fixture-service-key' ? 'service_role' : user ? 'authenticated' : 'anon';
    const result = await db.transaction(async (tx) => {
      await tx.exec(`set local role ${role}`);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user?.id || '']);
      const placeholders = params.map((_, index) => '$' + (index + 1)).join(', ');
      if (functionName === 'studydeck_devices') return (await tx.query('select * from public.studydeck_devices()')).rows;
      return (await tx.query(`select public.${functionName}(${placeholders}) as result`, params)).rows[0].result;
    });
    return send(response, 200, result);
  } catch (error) {
    return send(response, error.code === '42501' ? 403 : 500, {
      code: error.code || 'test_error', message: error.message,
    });
  }
});
server.listen(3121, '127.0.0.1');
