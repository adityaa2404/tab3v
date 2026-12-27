import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { alice, bob, createTestDatabase } from './fixture.mjs';

let db;
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function asRole(role, owner, run) {
  await db.exec(`set role ${role}`);
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner || '']);
    return await run();
  } finally {
    await db.exec('reset role');
  }
}

async function value(sql, args = []) {
  return (await db.query(sql, args)).rows[0].value;
}

async function issue(owner, code) {
  return asRole('authenticated', owner, () =>
    value('select public.studydeck_issue_pairing($1, $2) as value', [hash(code), 'Asia/Kolkata']));
}

async function pair(code, token, label = 'Galaxy Tab', csrf = token + '-csrf') {
  return asRole('service_role', null, () =>
    value('select public.studydeck_pair_device($1, $2, $3, $4) as value',
      [hash(code), hash(token), hash(csrf), label]));
}

async function bootstrap(token) {
  return asRole('service_role', null, () =>
    value('select public.studydeck_device_bootstrap($1) as value', [hash(token)]));
}

before(async () => { db = await createTestDatabase(); });
after(() => db?.close());

test('each owner gets the nine subjects and 52 topics once, and edits survive a repeat initialization', async () => {
  for (const owner of [alice, bob]) {
    await asRole('authenticated', owner, () => db.exec('select public.studydeck_initialize_owner()'));
  }
  await db.query("update public.subjects set name = 'Object-oriented programming' where owner_id = $1 and id = 'seed-oops'", [alice]);
  await asRole('authenticated', alice, async () => {
    await db.exec('select public.studydeck_initialize_owner()');
    const names = (await db.query('select name from public.subjects order by sort_order')).rows.map(({ name }) => name);
    assert.deepEqual(names, ['Object-oriented programming', 'DBMS', 'OS', 'CNS', 'LLD', 'HLD', 'Agentic AI', 'Go Lang', 'DSA']);
    assert.equal(await value('select count(*)::int as value from public.topics'), 52);
    assert.equal(await value("select timezone as value from public.settings"), 'Asia/Kolkata');
  });
  await asRole('authenticated', bob, () =>
    value("select name as value from public.subjects where id = 'seed-oops'").then((name) => assert.equal(name, 'OOPs')));
});

test('RLS blocks anonymous reads, unrelated owners and direct client mutations', async () => {
  await asRole('anon', null, async () => {
    await assert.rejects(db.exec('select * from public.subjects'), { code: '42501' });
    await assert.rejects(db.exec('select public.studydeck_initialize_owner()'), { code: '42501' });
  });
  await asRole('authenticated', alice, async () => {
    assert.equal(await value('select count(*)::int as value from public.subjects where owner_id = $1', [bob]), 0);
    await assert.rejects(db.exec("update public.subjects set name = 'No'"), { code: '42501' });
    await assert.rejects(db.exec('select * from studydeck_private.devices'), { code: '42501' });
    await assert.rejects(db.query('select public.studydeck_device_bootstrap($1)', [hash('other')]), { code: '42501' });
  });
  await asRole('service_role', null, () => assert.rejects(db.exec('select * from studydeck_private.devices'), { code: '42501' }));
});

test('composite references reject a foreign owner and mismatched topic attribution', async () => {
  await db.query("insert into public.subjects (owner_id,id,name,color) values ($1,'exclusive','Bob only','#000000')", [bob]);
  await assert.rejects(db.query(
    "insert into public.topics (owner_id,id,subject_id,name) values ($1,'foreign-topic','exclusive','Invalid')", [alice],
  ), { code: '23503' });
  await assert.rejects(db.query(
    "insert into public.tasks (owner_id,id,title,subject_id,topic_id) values ($1,'mismatch','Invalid','seed-os','seed-oops-1')", [alice],
  ), { code: '23503' });
});

test('pairing is expiring, single-use and owner-bound, and never returns credential hashes', async () => {
  assert.equal((await issue(alice, 'code-a')).status, 'issued');
  assert.equal((await issue(alice, 'expired-a')).status, 'issued');
  await db.query("update studydeck_private.pairing_codes set created_at = now() - interval '10 minutes', expires_at = now() - interval '5 minutes' where code_hash = $1", [hash('expired-a')]);
  assert.equal((await pair('expired-a', 'expired-token')).status, 'invalid_code');
  assert.equal((await pair('wrong', 'wrong-token')).status, 'invalid_code');
  const first = await pair('code-a', 'alice-token');
  assert.equal(first.status, 'paired');
  assert.match(first.devicePrefix, /^d-[a-f0-9]{32}$/);
  assert.equal((await pair('code-a', 'other-token')).status, 'invalid_code');
  assert.equal(await bootstrap('other-token'), null);
  const payload = await bootstrap('alice-token');
  assert.equal(payload.ownerId, alice);
  assert.equal(payload.deviceId, first.deviceId);
  assert.equal(payload.timezoneOffsetMinutes, 330);
  assert.equal(payload.syncCursor, '0');
  assert.equal(payload.snapshot.subjects.length, 9);
  assert.ok(payload.snapshot.subjects.some(({ name }) => name === 'Object-oriented programming'));
  assert.doesNotMatch(JSON.stringify(payload), /token_hash|csrf_hash|alice-token|code-a/);
  await asRole('authenticated', bob, async () => {
    assert.equal((await db.exec('select * from public.studydeck_devices()'))[0].rows.length, 0);
    assert.equal(await value("select public.studydeck_revoke_device($1) as value", [first.deviceId]), false);
    assert.equal(await value("select public.studydeck_rename_device($1, 'Invalid') as value", [first.deviceId]), false);
  });
  await asRole('authenticated', alice, async () => {
    assert.equal(await value("select public.studydeck_rename_device($1, 'Study tablet') as value", [first.deviceId]), true);
    assert.equal(await value('select label as value from public.studydeck_devices()'), 'Study tablet');
  });
  await asRole('service_role', null, async () => {
    assert.equal(await value('select public.studydeck_logout_device($1, $2) as value', [hash('alice-token'), hash('wrong')]), false);
    assert.equal(await value('select public.studydeck_logout_device($1, $2) as value', [hash('alice-token'), hash('alice-token-csrf')]), true);
  });
  assert.equal(await bootstrap('alice-token'), null);
});

test('the database rate limits both code issuance and anonymous pairing attempts', async () => {
  for (let index = 0; index < 5; index++) assert.equal((await issue(bob, 'bob-code-' + index)).status, 'issued');
  assert.equal((await issue(bob, 'extra')).status, 'rate_limited');
  await db.exec('delete from studydeck_private.pair_rate_limit');
  for (let index = 0; index < 30; index++) assert.equal((await pair('bad', 'attempt-' + index)).status, 'invalid_code');
  assert.equal((await pair('bob-code-0', 'bob-token')).status, 'rate_limited');
  await db.exec("update studydeck_private.pair_rate_limit set window_at = now() - interval '2 minutes'");
  assert.equal((await pair('bob-code-0', 'bob-token')).status, 'paired');
  const id = (await bootstrap('bob-token')).deviceId;
  await asRole('authenticated', bob, async () => {
    assert.equal(await value('select public.studydeck_revoke_device($1) as value', [id]), true);
  });
  assert.equal(await bootstrap('bob-token'), null);
});

test('tracked intervals cannot overlap on insert or restore, but utility time and another owner are independent', async () => {
  const addSession = (owner, id, tracked) => db.query(
    `insert into public.study_sessions (owner_id,id,timer_kind,phase,tracked,subject_id,started_ms,ended_ms,outcome,provenance)
     values ($1,$2,'free',$3,$4,'seed-oops',0,1000,'completed','timer')`,
    [owner, id, tracked ? 'focus' : 'utility', tracked],
  );
  const addSegment = (owner, id, start, end) => db.query(
    "insert into public.session_segments values ($1,$2,'section',0,$3,$4)", [owner, id, start, end],
  );
  await addSession(alice, 'first', true);
  await addSession(alice, 'second', true);
  await addSession(alice, 'utility', false);
  await addSession(bob, 'first', true);
  await addSegment(alice, 'first', 0, 500);
  await assert.rejects(addSegment(alice, 'second', 499, 1000), { code: '23P01' });
  await assert.rejects(addSegment(alice, 'second', 500, 1001), { code: '23514' });
  await addSegment(alice, 'second', 500, 1000);
  await addSegment(alice, 'utility', 0, 1000);
  await addSegment(bob, 'first', 0, 1000);
  await db.query("update public.study_sessions set deleted_at = now() where owner_id = $1 and id = 'second'", [alice]);
  await addSession(alice, 'third', true);
  await addSegment(alice, 'third', 500, 1000);
  await assert.rejects(db.query(
    "update public.study_sessions set deleted_at = null where owner_id = $1 and id = 'second'", [alice],
  ), { code: '23P01' });
});
