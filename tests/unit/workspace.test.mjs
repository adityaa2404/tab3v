import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const context = { window: {}, studyCities: Object.keys(JSON.parse(readFileSync('src/server/cities.json', 'utf8'))) };
for (const name of ['01-store', '02-model']) {
  runInNewContext(readFileSync('src/legacy/' + name + '.js', 'utf8'), context);
}
const local = context.window.StudyDeckLocal;
const fresh = () => {
  const state = local.fresh();
  local.seed(state);
  return state;
};
const focus = { phase: 'focus', focus: 1, short: 1, long: 1, target: 2, subjectId: 'seed-os' };
const now = local.calendarTime('2026-01-31', '23:59');

test('study at midnight credits the completed interval once, including after archive and restore', () => {
  const state = fresh();
  local.startTimer(state, 'pomodoro', focus, now);
  assert.throws(() => local.manualSession(state, {
    kind: 'pomodoro', date: '2026-01-31', start: '23:59', endDate: '2026-02-01', end: '00:01', subjectId: 'seed-os'
  }, null, now + 120000));
  local.reconcile(state, now + 60000);
  const entry = local.rows(state, 'sessions', false)[0];
  assert.equal(local.summary(state, now, now + 60000).completed, 0);
  const next = local.summary(state, now + 60000, now + local.day);
  assert.equal(next.total, 0);
  assert.equal(next.completed, 1);
  local.archive(state, 'sessions', entry.id, true);
  assert.equal(local.summary(state, now, now + local.day).total, 0);
  local.archive(state, 'sessions', entry.id, false);
  assert.equal(local.summary(state, now, now + local.day).total, 60000);
});

test('restoring a task restores only children archived alongside it', () => {
  const state = fresh();
  const parent = local.save(state, 'tasks', { name: 'Chapter' });
  const old = local.save(state, 'tasks', { name: 'Old', parentId: parent.id });
  local.archive(state, 'tasks', old.id, true);
  const child = local.save(state, 'tasks', { name: 'New', parentId: parent.id });
  local.archive(state, 'tasks', parent.id, true);
  local.archive(state, 'tasks', parent.id, false);
  assert.equal(state.entities.tasks[child.id].archived, false);
  assert.equal(state.entities.tasks[old.id].archived, true);
});

test('M3 seeds once and preserves stable IDs, revisions and local operations', () => {
  const state = fresh();
  assert.equal(local.rows(state, 'subjects', false).length, 9);
  assert.equal(local.rows(state, 'topics', false).length, 52);
  const subject = local.save(state, 'subjects', { name: 'Networks', color: '#664422' }, 'seed-os');
  assert.equal(local.seed(state), false);
  assert.equal(state.entities.subjects[subject.id].name, 'Networks');
  local.archive(state, 'subjects', subject.id, true);
  local.archive(state, 'subjects', subject.id, false);
  assert.equal(state.outbox.length, 3);
  assert.equal(new Set(state.outbox.map(item => item.id)).size, 3);
  assert.equal(state.outbox[0].value.revision, 1);
  assert.equal(state.entities.subjects[subject.id].revision, 3);
});

test('M4 paused focus survives reload and late reconciliation credits the deadline once', () => {
  let state = fresh();
  local.startTimer(state, 'pomodoro', focus, now);
  local.timerAction(state, 'pomodoro', 'pause', now + 20000);
  state = local.copy(state);
  local.timerAction(state, 'pomodoro', 'resume', now + 50000);
  assert.equal(local.reconcile(state, now + 89999), false);
  assert.equal(local.reconcile(state, now + local.day), true);
  assert.equal(local.reconcile(state, now + local.day), false);
  assert.equal(state.timer_state.pomodoro.phase, 'short');
  assert.equal(local.summary(state, now, now + 60000).total, 30000);
  const next = local.summary(state, now + 60000, now + local.day);
  assert.equal(next.total, 30000);
  assert.equal(next.completed, 1);
});

test('M4 permits parallel utility time, blocks double tracking and saves laps beyond 24 hours', () => {
  const state = fresh();
  local.startTimer(state, 'pomodoro', focus, now);
  assert.throws(() => local.startTimer(state, 'free', { mode: 'stopwatch', track: true, subjectId: 'seed-os' }, now));
  local.startTimer(state, 'free', { mode: 'stopwatch' }, now);
  local.reconcile(state, now + 60001);
  const end = now + 25 * 3600000;
  local.timerAction(state, 'free', 'lap', end);
  local.timerAction(state, 'free', 'stop', end);
  const session = local.rows(state, 'sessions', false).find(item => item.kind === 'free');
  assert.equal(local.duration(session.laps[0].elapsed, true), '25:00:00');
  local.updateLap(state, session.id, session.laps[0].id, { name: 'Checkpoint' });
  assert.equal(state.entities.sessions[session.id].laps[0].name, 'Checkpoint');
  assert.equal(local.summary(state, now, end).total, 60000);
});

test('M5 monthly completion clamps February, retains the anchor and reopens safely', () => {
  const state = fresh();
  const task = local.save(state, 'tasks', { name: 'Review', repeat: 'monthly', due: '2026-01-31' });
  const feb = local.completeTask(state, task.id, now).nextId;
  assert.equal(state.entities.tasks[feb].due, '2026-02-28');
  local.completeTask(state, task.id, now);
  assert.equal(local.rows(state, 'tasks', false).length, 1);
  assert.equal(local.completeTask(state, task.id, now).nextId, feb);
  const mar = local.completeTask(state, feb, local.calendarTime('2026-02-28')).nextId;
  assert.equal(state.entities.tasks[mar].due, '2026-03-31');
});

test('changing a utility session to tracked study keeps its exact saved intervals', () => {
  const state = fresh();
  local.startTimer(state, 'free', { mode: 'stopwatch' }, now);
  local.timerAction(state, 'free', 'pause', now + 5000);
  local.timerAction(state, 'free', 'resume', now + 15000);
  local.timerAction(state, 'free', 'stop', now + 30000);
  const saved = local.rows(state, 'sessions', false)[0];
  assert.equal(local.summary(state, now, now + 30000).total, 0);
  const edit = local.manualSession(state, {
    kind: 'free', track: true, subjectId: 'seed-os', keepIntervals: true
  }, saved.id, now + 30000);
  assert.equal(edit.id, saved.id);
  assert.equal(edit.provenance, 'edited');
  assert.equal(JSON.stringify(edit.segments), JSON.stringify(saved.segments));
  const summary = local.summary(state, now, now + 30000);
  assert.equal(summary.subjects['seed-os'], 20000);
  assert.equal(summary.free, 20000);
  assert.equal(summary.completed, 0);
  assert.equal(local.studyTime(summary.free), '00:00:20');
});

test('M6–7 event and resource restore is additive and excludes timer runtime and outbox', () => {
  const state = fresh();
  local.save(state, 'drafts', { name: 'Review', startDate: '2026-02-01', allDay: true });
  local.save(state, 'resources', { name: 'Outline', kind: 'note', notes: 'Read next' });
  const backup = local.exportState(state);
  assert.doesNotMatch(backup, /timer_state|outbox/);
  const records = local.readBackup(backup);
  const restored = fresh();
  assert.equal(local.mergeBackup(restored, records, false, now).added, 2);
  assert.equal(local.mergeBackup(restored, records, false, now).added, 0);
  assert.equal(local.rows(restored, 'resources', false)[0].notes, 'Read next');
  assert.throws(() => local.save(restored, 'resources', { name: 'Unsafe', url: 'javascript:alert(1)' }));
});
