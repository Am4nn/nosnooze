import { test } from 'node:test';
import assert from 'node:assert/strict';
import { darkness, darkSince, EMPTY_CHECKLIST, MIN_LIGHT, meanLuminance, updateChecklist } from '../public/js/camera-readings.js';
import { parseTime, sleepVerdict, tonightMarks } from '../public/js/clock.js';
import { CHECKS, summarize } from '../public/js/check-rows.js';

test('typed times are read as 24-hour HH:MM, and anything else is refused', () => {
  const read = { '6:30': '06:30', '06:30': '06:30', ' 0630 ': '06:30', '630': '06:30', '23.05': '23:05', '0:00': '00:00' };
  for (const [typed, time] of Object.entries(read)) assert.equal(parseTime(typed), time, typed);
  for (const typed of ['', '24:00', '6:60', '12345', 'six', '6:3', '-1:00']) assert.equal(parseTime(typed), null, typed);
});

test('tonight shows now, the reminder still to come, the ring and the re-check', () => {
  const ring = new Date(2026, 11, 3, 6, 30);
  const marks = (now, reminder) => tonightMarks(now, ring, reminder).map((m) => `${m.kind} ${m.time}`);
  assert.deepEqual(marks(new Date(2026, 11, 2, 22, 5), '23:30'), ['now 22:05', 'reminder 23:30', 'ring 06:30', 'recheck +30 min']);
  assert.deepEqual(marks(new Date(2026, 11, 2, 23, 45), '23:30'), ['now 23:45', 'ring 06:30', 'recheck +30 min']);
  assert.deepEqual(marks(new Date(2026, 11, 3, 1, 0), '05:00'), ['now 01:00', 'reminder 05:00', 'ring 06:30', 'recheck +30 min']);
  assert.deepEqual(tonightMarks(new Date(), null, '23:30'), []);
});

test('a ring more than a day away names its weekday', () => {
  const ring = tonightMarks(new Date(2026, 11, 2, 22, 0), new Date(2026, 11, 5, 8, 0), '23:30').find((m) => m.kind === 'ring');
  assert.equal(ring.time, 'Sat 08:00');
});

test('a jump in wall-clock time between two looks means the laptop slept', () => {
  const start = 1_000_000;
  // The server answers the sleep request only after its early-failure window, which on a real sleep ends after the wake.
  assert.equal(sleepVerdict(start, start, start + 125_000), 'slept');
  assert.equal(sleepVerdict(start, start, start + 3_100), 'waiting');
  assert.equal(sleepVerdict(start, start + 60_000, start + 61_000), 'waiting');
  assert.equal(sleepVerdict(start, start + 60_000, start + 190_000), 'slept');
  assert.equal(sleepVerdict(start, start + 240_500, start + 241_500), 'awake');
});

test('light is the mean brightness of the frame, from 0 to 1', () => {
  const pixels = (...rgb) => Uint8ClampedArray.from(rgb.flatMap((c) => [...c, 255]));
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
  near(meanLuminance(pixels([0, 0, 0], [0, 0, 0])), 0);
  near(meanLuminance(pixels([255, 255, 255])), 1);
  near(meanLuminance(pixels([255, 255, 255], [0, 0, 0])), 0.5);
  assert.ok(meanLuminance(pixels([20, 20, 20])) < MIN_LIGHT);
  assert.ok(meanLuminance(pixels([90, 90, 90])) >= MIN_LIGHT);
});

test('darkness is timed from the first dark frame and starts over as soon as there is light', () => {
  assert.equal(darkSince(null, MIN_LIGHT, 1000), null);
  assert.equal(darkSince(null, MIN_LIGHT - 0.01, 1000), 1000);
  assert.equal(darkSince(1000, 0, 9000), 1000);
  assert.equal(darkSince(1000, MIN_LIGHT, 9000), null);
});

test('a dark frame asks for a light after 5 s and gives up on the camera after 60 s', () => {
  assert.equal(darkness(null, 100_000), 'lit');
  assert.equal(darkness(0, 4999), 'lit');
  assert.equal(darkness(0, 5000), 'hint');
  assert.equal(darkness(0, 59_999), 'hint');
  assert.equal(darkness(0, 60_000), 'fallback');
});

test('a pose ticks its box only after holding for half a second, and stays ticked', () => {
  let list = EMPTY_CHECKLIST;
  list = updateChecklist(list, 'standing', true, 1000);
  assert.deepEqual([list.person, list.standing], [false, false]);
  list = updateChecklist(list, 'standing', true, 1400);
  assert.equal(list.standing, false);
  list = updateChecklist(list, 'standing', true, 1500);
  assert.deepEqual([list.person, list.standing, list.lying], [true, true, false]);
  list = updateChecklist(list, 'lying', false, 1600);
  list = updateChecklist(list, 'away', false, 2200);
  assert.deepEqual([list.standing, list.lying, list.light], [true, false, false]);
  list = updateChecklist(list, 'lying', true, 2300);
  list = updateChecklist(list, 'lying', true, 2800);
  assert.deepEqual([list.person, list.standing, list.lying, list.light], [true, true, true, true]);
});

test('every server check has a row, and the summary counts rows by state', () => {
  const ids = CHECKS.map((c) => c.id);
  for (const id of ['nextAlarm', 'ringTask', 'wakeTimers', 'signIn', 'lid', 'songs', 'volume', 'vision', 'room', 'lamp']) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(summarize(['pass', 'pass', 'fail', 'run', 'ask', 'todo']), { pass: 2, fail: 1, run: 2, todo: 1 });
});
