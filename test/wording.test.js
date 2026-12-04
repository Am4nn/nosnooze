import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alarmLine, describeChanges, duration, planLabel, runWhen, tonight } from '../public/js/wording.js';
import { fixLine, lastStates } from '../public/js/check-rows.js';
import { dateKey, nextAlarm } from '../public/js/logic/next-alarm.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (day, hours, minutes = 0) => new Date(2026, 11, day, hours, minutes);
const WEEK = { mon: '06:30', tue: '06:30', wed: '06:30', thu: '06:30', fri: '06:30', sat: '08:00', sun: null };
const EXTRAS_OFF = { plan: false, bedtime: false, squats: false, selfie: false };
const SAVED = { weekdays: WEEK, override: null, reminderTime: '23:30', cameraMatch: 'C270', visionModel: 'qwen2.5vl:3b', lampPort: null, name: '', extras: EXTRAS_OFF, plan: '' };

test('durations are hours and minutes, or days and hours past a day', () => {
  assert.equal(duration(7 * HOUR + 12 * MIN), '7 h 12 min');
  assert.equal(duration(7 * HOUR), '7 h');
  assert.equal(duration(45 * MIN), '45 min');
  assert.equal(duration(31 * HOUR + 20 * MIN), '1 day 7 h');
  assert.equal(duration(72 * HOUR), '3 days');
  // A countdown rounds up, so it never says less time than is left.
  assert.equal(duration(7 * HOUR + 11 * MIN + 1000), '7 h 12 min');
  assert.equal(duration(10_000), '1 min');
});

test('the line under the next alarm gives its date, any one-off for it, and the time left, never the time again', () => {
  const now = at(2, 23, 18);
  assert.deepEqual(alarmLine(at(3, 6, 30), null, now), ['Thu 3 Dec', 'in 7 h 12 min']);
  assert.deepEqual(alarmLine(at(3, 7, 15), { date: '2026-12-03', time: '07:15' }, now), ['Thu 3 Dec', 'just tomorrow', 'in 7 h 57 min']);
  assert.deepEqual(alarmLine(at(4, 6, 30), { date: '2026-12-03', time: null }, now), ['Fri 4 Dec', 'tomorrow skipped', 'in 1 day 7 h']);
  assert.deepEqual(alarmLine(null, null, now), ['No alarm set', 'switch on a day']);
});

test('after midnight a one-off for the coming morning is said to be today, and an old one is not mentioned', () => {
  const now = at(3, 0, 40);
  assert.deepEqual(alarmLine(at(3, 7, 15), { date: '2026-12-03', time: '07:15' }, now), ['Thu 3 Dec', 'just today', 'in 6 h 35 min']);
  assert.deepEqual(alarmLine(at(3, 6, 30), { date: '2026-12-02', time: null }, now), ['Thu 3 Dec', 'in 5 h 50 min']);
});

test('tonight shows the ring and its re-check, for a ring within a day, and never how long the sleep is', () => {
  assert.deepEqual(tonight(at(3, 7, 15), at(2, 22, 0)), { ring: '07:15', recheck: '07:45' });
  assert.deepEqual(tonight(at(3, 23, 50), at(3, 20, 0)), { ring: '23:50', recheck: '00:20' });
  assert.equal(tonight(at(4, 6, 30), at(2, 22, 0)), null);
  assert.equal(tonight(null, at(2, 22, 0)), null);
});

// On a day off the morning Settings changes is today until noon, but the plan is for the next ring, tomorrow.
test("the plan is named for the next ring's morning", () => {
  assert.equal(planLabel(at(5, 7, 30), at(5, 3, 40)), "Today's plan");
  assert.equal(planLabel(at(6, 7, 30), at(5, 9, 0)), "Tomorrow's plan");
  assert.equal(planLabel(at(8, 7, 30), at(5, 9, 0)), "Next morning's plan");
  assert.equal(planLabel(null, at(5, 9, 0)), "Next morning's plan");
});

test('unsaved changes are named the way they were made', () => {
  const draft = { ...SAVED, weekdays: { ...WEEK, sun: '09:00', sat: null, mon: '07:00' }, override: { date: '2026-12-03', time: '07:15' } };
  assert.deepEqual(describeChanges(SAVED, draft, 'tomorrow'), ['Monday 07:00', 'Saturday off', 'Sunday on', 'tomorrow 07:15']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, override: { date: '2026-12-03', time: null } }, 'today'), ['today skipped']);
  assert.deepEqual(describeChanges({ ...SAVED, override: { date: '2026-12-03', time: null } }, SAVED, 'tomorrow'), ['tomorrow usual']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, reminderTime: '22:45', cameraMatch: 'Logitech', lampPort: 'COM3', name: 'Sam' }, 'tomorrow'), ['reminder 22:45', 'camera', 'lamp COM3', 'your name']);
  assert.deepEqual(describeChanges({ ...SAVED, lampPort: 'COM3' }, SAVED, 'tomorrow'), ['no lamp']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED }, 'tomorrow'), []);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, extras: { ...EXTRAS_OFF, bedtime: true, selfie: true } }, 'tomorrow'), ['Bedtime from wake time on', 'Morning selfie on']);
  assert.deepEqual(describeChanges({ ...SAVED, extras: { ...EXTRAS_OFF, squats: true } }, SAVED, 'tomorrow'), ['Squats task off']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, plan: 'Kettle on' }, 'today'), ['your plan']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, alarmVolume: 0.6, riseSeconds: 0 }, 'tomorrow'), ['alarm volume 60%', 'climb 0 s']);
  assert.deepEqual(describeChanges(SAVED, { ...SAVED, washroomMinutes: 25, extras: { ...EXTRAS_OFF, voice: true } }, 'tomorrow'), ['washroom 25 min', 'Voice guide on']);
  assert.deepEqual(describeChanges({ ...SAVED, recordCamera: true }, { ...SAVED, recordCamera: false }, 'tomorrow'), ['recording off']);
});

test('a run from today says only its time, an older one its date', () => {
  const now = at(2, 23, 18);
  assert.equal(runWhen(at(2, 17, 2), now), 'today 17:02');
  assert.equal(runWhen(at(1, 9, 0), now), 'Tue 1 Dec, 09:00');
});

test('the last run is read check by check in the page order, so a run in any order or with new checks still shows', () => {
  const last = { at: '2026-12-02T17:02:00.000Z', results: [{ id: 'sleep', state: 'fail' }, { id: 'nextAlarm', state: 'pass' }, { id: 'gone', state: 'pass' }] };
  const states = lastStates(last);
  assert.equal(states.length, 15);
  assert.equal(states[0], 'pass');
  assert.equal(states.at(-1), 'fail');
  assert.equal(states.filter((s) => s === 'todo').length, 13);
  assert.deepEqual(lastStates(null), Array(15).fill('todo'));
});

test('a failed check says the problem, then the fix, as one sentence each', () => {
  assert.equal(fixLine('no mp3 in the songs folder', 'Put mp3 files in the songs folder, then retest.'), 'No mp3 in the songs folder. Put mp3 files in the songs folder, then retest.');
  assert.equal(fixLine('Not heard.', 'Turn the speakers on, then retest.'), 'Not heard. Turn the speakers on, then retest.');
  assert.equal(fixLine(String.raw`Run windows\setup.ps1 as admin`, undefined), String.raw`Run windows\setup.ps1 as admin.`);
});

test('the pages work out the next alarm by the same rule as the server', () => {
  const settings = { ...SAVED, override: { date: '2026-12-03', time: null } };
  assert.deepEqual(nextAlarm(settings, at(2, 22, 0)), at(4, 6, 30));
  assert.equal(dateKey(at(3, 6, 30)), '2026-12-03');
});
