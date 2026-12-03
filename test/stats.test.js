import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGoodMorning, recent, streaks } from '../public/js/logic/stats.js';

const MIN = 60_000;
const RING = '2026-12-03T06:30:00.000Z';
const afterRing = (ms) => new Date(Date.parse(RING) + ms).toISOString();
const morning = (over = {}) => ({ date: '2026-12-03', kind: 'morning', ringAt: RING, upAt: afterRing(2 * MIN), doneAt: afterRing(18 * MIN), tasks: [], recheck: 'up', plan: '', good: true, selfie: false, ...over });
const day = (date, good) => morning({ date, good });

test('a good morning is up within 10 minutes of the ring, with the tasks finished', () => {
  assert.equal(isGoodMorning(morning({ upAt: afterRing(9 * MIN + 59_000) })), true);
  assert.equal(isGoodMorning(morning({ upAt: afterRing(10 * MIN + 1000) })), false);
  assert.equal(isGoodMorning(morning({ upAt: null })), false);
  assert.equal(isGoodMorning(morning({ doneAt: null })), false);
});

test('the streak counts good mornings in date order, and the best is the longest run', () => {
  const pattern = [true, true, false, true, true, true];
  const records = pattern.map((good, i) => day(`2026-11-${String(20 + i).padStart(2, '0')}`, good));
  assert.deepEqual(streaks(records, '2026-12-03'), { current: 3, best: 3 });
  assert.deepEqual(streaks([...records].reverse(), '2026-12-03'), { current: 3, best: 3 });
  assert.deepEqual(streaks([...records.slice(0, 2), day('2026-11-23', true), day('2026-11-24', false)], '2026-12-03'), { current: 0, best: 3 });
  assert.deepEqual(streaks([], '2026-12-03'), { current: 0, best: 0 });
});

test('a day without a record neither counts nor breaks the streak', () => {
  assert.deepEqual(streaks([day('2026-12-01', true), day('2026-12-03', true)], '2026-12-03'), { current: 2, best: 2 });
});

test('a morning dated after today, from a clock that was set wrong, is left out of the streak', () => {
  assert.deepEqual(streaks([day('2026-12-02', true), day('2026-12-05', false)], '2026-12-03'), { current: 1, best: 1 });
});

test('recent counts the mornings of the last 14 local days, today included, and how many were good', () => {
  const records = [day('2026-11-19', true), day('2026-11-20', true), day('2026-12-01', false), day('2026-12-03', true)];
  assert.deepEqual(recent(records, '2026-12-03'), { good: 2, total: 3 });
  assert.deepEqual(recent(records, '2026-12-03', 1), { good: 1, total: 1 });
  assert.deepEqual(recent(records, '2026-03-01'), { good: 0, total: 0 });
});
