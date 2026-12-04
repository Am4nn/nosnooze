import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitsAlarm, shouldExit } from '../server/lifetime.js';

const MIN = 60_000;
const now = new Date('2026-12-03T10:00:00Z');
const idle = { session: null, armed: { at: null }, now, lastUiBeatAt: null, startedAt: new Date(now - 5 * MIN) };
const at = (offsetMin) => ({ at: new Date(now.getTime() + offsetMin * MIN).toISOString() });

test('exits when nothing needs the app', () => assert.equal(shouldExit(idle), true));
test('exits with no armed record at all', () => assert.equal(shouldExit({ ...idle, armed: null }), true));

test('a ringing session keeps it alive', () => {
  assert.equal(shouldExit({ ...idle, session: { kind: 'morning', phase: 'ringing' } }), false);
});

test('a passed session waiting for its re-check keeps it alive', () => {
  assert.equal(shouldExit({ ...idle, session: { phase: 'passed', recheckDueAt: now.toISOString() } }), false);
});

test('finished sessions do not keep it alive', () => {
  for (const phase of ['stopped', 'gaveUp']) assert.equal(shouldExit({ ...idle, session: { phase } }), true);
  assert.equal(shouldExit({ ...idle, session: { kind: 'recheck', phase: 'passed' } }), true);
});

test('the keep-alive window starts a minute before the wake task fires', () => {
  assert.equal(shouldExit({ ...idle, armed: at(6) }), false);
  assert.equal(shouldExit({ ...idle, armed: at(6.01) }), true);
  assert.equal(shouldExit({ ...idle, armed: at(30) }), true);
});

test('an overdue alarm keeps it alive until the late window has passed', () => {
  assert.equal(shouldExit({ ...idle, armed: at(-119) }), false);
  assert.equal(shouldExit({ ...idle, armed: at(-120) }), true);
});

test('a recent page heartbeat keeps it alive for five minutes, a stale one does not', () => {
  assert.equal(shouldExit({ ...idle, lastUiBeatAt: new Date(now - 299_000) }), false);
  assert.equal(shouldExit({ ...idle, lastUiBeatAt: new Date(now - 300_000) }), true);
});

test('a session that just ended keeps it alive for a minute so the alarm page can show the end', () => {
  const ended = (secondsAgo) => ({ phase: 'stopped', endedAt: new Date(now - secondsAgo * 1000).toISOString() });
  assert.equal(shouldExit({ ...idle, session: ended(59) }), false);
  assert.equal(shouldExit({ ...idle, session: ended(60) }), true);
});

test('a fresh process stays up for the startup grace', () => {
  assert.equal(shouldExit({ ...idle, startedAt: new Date(now - 59_000) }), false);
  assert.equal(shouldExit({ ...idle, startedAt: new Date(now - 60_000) }), true);
});

test('awaitsAlarm covers the lead, the alarm time and the late window', () => {
  assert.equal(awaitsAlarm(at(6), now), true);
  assert.equal(awaitsAlarm(at(7), now), false);
  assert.equal(awaitsAlarm(at(-60), now), true);
  assert.equal(awaitsAlarm({ at: null }, now), false);
  assert.equal(awaitsAlarm(null, now), false);
});
