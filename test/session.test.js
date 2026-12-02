import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueRecheck, endNotice, reduce, startSession } from '../server/session.js';
import { isActive, isRehearsal } from '../public/js/logic/active.js';

const MIN = 60_000;
const start = new Date('2026-12-03T06:00:00Z');
const after = (ms, from = start) => new Date(from.getTime() + ms);

test('a morning session never gives up on its own', () => {
  const session = startSession('morning', start);
  assert.equal(reduce(session, { type: 'tick' }, after(5 * 60 * MIN)).phase, 'ringing');
});

test('passing a morning session schedules the re-check 30 minutes later', () => {
  const passed = reduce(startSession('morning', start), { type: 'pass' }, after(2 * MIN));
  assert.equal(passed.phase, 'passed');
  assert.equal(passed.passedAt, after(2 * MIN).toISOString());
  assert.equal(passed.recheckDueAt, after(32 * MIN).toISOString());
});

test('an early check-in runs like a morning: it never gives up, and its pass schedules the re-check 30 minutes later', () => {
  const alarmAt = after(40 * MIN).toISOString();
  const early = startSession('early', start, { alarmAt });
  assert.deepEqual(early, { kind: 'early', phase: 'ringing', startedAt: start.toISOString(), alarmAt });
  assert.equal(reduce(early, { type: 'tick' }, after(5 * 60 * MIN)).phase, 'ringing');
  const passed = reduce(early, { type: 'pass' }, after(12 * MIN));
  assert.equal(passed.recheckDueAt, after(42 * MIN).toISOString());
  assert.equal(passed.alarmAt, alarmAt);
  assert.equal(isActive(passed), true);
});

test('a rehearsal runs like a morning, but its demo re-check comes one minute after the pass', () => {
  const ringsAt = after(30_000).toISOString();
  const rehearsal = startSession('rehearsal', start, { ringsAt });
  assert.deepEqual(rehearsal, { kind: 'rehearsal', phase: 'ringing', startedAt: start.toISOString(), ringsAt });
  assert.equal(reduce(rehearsal, { type: 'tick' }, after(5 * 60 * MIN)).phase, 'ringing');
  const passed = reduce(rehearsal, { type: 'pass' }, after(12 * MIN));
  assert.equal(passed.recheckDueAt, after(13 * MIN).toISOString());
  assert.equal(dueRecheck(passed, after(13 * MIN - 1)), false);
  assert.equal(dueRecheck(passed, after(13 * MIN)), true);
});

test('a rehearsal and the re-check it schedules are rehearsals; nothing else is', () => {
  assert.equal(isRehearsal(startSession('rehearsal', start)), true);
  assert.equal(isRehearsal(startSession('recheck', start, { rehearsal: true })), true);
  for (const kind of ['morning', 'early', 'recheck']) assert.equal(isRehearsal(startSession(kind, start)), false, kind);
  assert.equal(isRehearsal(null), false);
});

test('the re-check is due at exactly 30 minutes, not before', () => {
  const passed = reduce(startSession('morning', start), { type: 'pass' }, start);
  assert.equal(dueRecheck(passed, after(29 * MIN)), false);
  assert.equal(dueRecheck(passed, after(30 * MIN)), true);
});

test('a ringing session is never due for a re-check', () => {
  assert.equal(dueRecheck(startSession('morning', start), after(60 * MIN)), false);
});

test('a re-check gives up after 10 minutes', () => {
  const session = startSession('recheck', start);
  assert.equal(reduce(session, { type: 'tick' }, after(10 * MIN - 1000)).phase, 'ringing');
  assert.equal(reduce(session, { type: 'tick' }, after(10 * MIN)).phase, 'gaveUp');
});

test('stop ends a ringing session', () => {
  assert.equal(reduce(startSession('morning', start), { type: 'stop' }, start).phase, 'stopped');
});

test('passing a re-check schedules nothing further', () => {
  const passed = reduce(startSession('recheck', start), { type: 'pass' }, after(MIN));
  assert.equal(passed.phase, 'passed');
  assert.equal(passed.recheckDueAt, undefined);
  assert.equal(dueRecheck(passed, after(60 * MIN)), false);
});

test('events do not revive a finished session', () => {
  const stopped = reduce(startSession('morning', start), { type: 'stop' }, start);
  assert.deepEqual(reduce(stopped, { type: 'pass' }, after(MIN)), stopped);
});

test('every way a session ends records when', () => {
  const ringing = startSession('morning', start);
  assert.equal(reduce(ringing, { type: 'stop' }, after(MIN)).endedAt, after(MIN).toISOString());
  const recheck = startSession('recheck', start);
  assert.equal(reduce(recheck, { type: 'tick' }, after(10 * MIN)).endedAt, after(10 * MIN).toISOString());
  assert.equal(reduce(recheck, { type: 'pass' }, after(MIN)).endedAt, after(MIN).toISOString());
  const waiting = reduce(ringing, { type: 'pass' }, after(MIN));
  assert.equal(waiting.endedAt, undefined);
  assert.equal(reduce(waiting, { type: 'stop' }, after(2 * MIN)).endedAt, after(2 * MIN).toISOString());
});

test('a re-check missed by more than its 10 minutes is given up on a tick and is no longer due', () => {
  const passed = reduce(startSession('morning', start), { type: 'pass' }, start);
  assert.equal(dueRecheck(passed, after(40 * MIN - 1000)), true);
  assert.equal(reduce(passed, { type: 'tick' }, after(40 * MIN - 1000)), passed);
  assert.equal(dueRecheck(passed, after(40 * MIN)), false);
  const missed = reduce(passed, { type: 'tick' }, after(40 * MIN));
  assert.equal(missed.phase, 'gaveUp');
  assert.equal(missed.endedAt, after(40 * MIN).toISOString());
});

test('a session is active while it rings and while its re-check is still to come', () => {
  const ringing = startSession('morning', start);
  const waiting = reduce(ringing, { type: 'pass' }, start);
  assert.equal(isActive(ringing), true);
  assert.equal(isActive(waiting), true);
  assert.equal(isActive(reduce(waiting, { type: 'stop' }, start)), false);
  assert.equal(isActive(reduce(startSession('recheck', start), { type: 'pass' }, start)), false);
  assert.equal(isActive(null), false);
});

test('a rehearsal that is over, however it ended, tells the app window nothing was saved', () => {
  const rehearsal = startSession('rehearsal', start, { ringsAt: after(MIN).toISOString() });
  const said = (before, event) => endNotice(before, reduce(before, event, after(3 * MIN)));
  assert.equal(said(rehearsal, { type: 'stop' }), 'Rehearsal ended · nothing saved');
  const waiting = reduce(rehearsal, { type: 'pass' }, after(2 * MIN));
  assert.equal(endNotice(rehearsal, waiting), null);
  assert.equal(said(waiting, { type: 'stop' }), 'Rehearsal ended · nothing saved');
  const demo = startSession('recheck', after(3 * MIN), { rehearsal: true });
  assert.equal(said(demo, { type: 'pass' }), 'Rehearsal ended · nothing saved');
  assert.equal(endNotice(demo, reduce(demo, { type: 'tick' }, after(20 * MIN))), 'Rehearsal ended · nothing saved');
});

test('an early check-in that passes names its re-check time; other endings and other kinds say nothing', () => {
  const early = startSession('early', new Date(2026, 11, 3, 6, 0), { alarmAt: new Date(2026, 11, 3, 6, 30).toISOString() });
  const passed = reduce(early, { type: 'pass' }, new Date(2026, 11, 3, 6, 42));
  assert.equal(endNotice(early, passed), 'Morning done early · re-check at 07:12');
  assert.equal(endNotice(early, reduce(early, { type: 'stop' }, start)), null);
  const morning = startSession('morning', start);
  assert.equal(endNotice(morning, reduce(morning, { type: 'pass' }, after(MIN))), null);
  assert.equal(endNotice(morning, reduce(morning, { type: 'stop' }, after(MIN))), null);
});
