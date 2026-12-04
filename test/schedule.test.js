import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PLAN_LENGTH, nextAlarm, validateSettings, defaultSettings } from '../server/schedule.js';
import { bedtimeFor, comingMorning, reminderFor } from '../public/js/logic/next-alarm.js';

const settingsWith = (changes) => ({ ...defaultSettings(), ...changes });
const withWeekdays = (changes) => ({ weekdays: { ...defaultSettings().weekdays, ...changes } });
// 2026-12-07 is a Monday.
const at = (day, time) => new Date(`2026-12-${String(day).padStart(2, '0')}T${time}:00`);

// 2026-12-05 is a Saturday.
test("Settings changes today's morning while its ring is still to come, and tomorrow's once it has rung", () => {
  const s = settingsWith(withWeekdays({ sat: '07:30' }));
  assert.equal(comingMorning(s, at(5, '03:40')), '2026-12-05');
  assert.equal(comingMorning(s, at(5, '07:29')), '2026-12-05');
  assert.equal(comingMorning(s, at(5, '07:30')), '2026-12-06');
  assert.equal(comingMorning(s, at(5, '08:00')), '2026-12-06');
  assert.equal(comingMorning(s, at(4, '22:00')), '2026-12-05');
});

// An early check-in that passed leaves the server armed for the next alarm, though today's time is still ahead.
test("today's ring the server no longer arms was already done, so Settings changes tomorrow's", () => {
  const s = settingsWith(withWeekdays({ sat: '07:30' }));
  assert.equal(comingMorning(s, at(5, '06:45'), at(6, '07:30')), '2026-12-06');
  assert.equal(comingMorning(s, at(5, '06:45'), at(5, '07:30')), '2026-12-05');
  assert.equal(comingMorning(s, at(5, '06:45'), null), '2026-12-05');
});

test('on a day with no ring Settings changes today until noon, then tomorrow', () => {
  const s = settingsWith(withWeekdays({ sat: null }));
  assert.equal(comingMorning(s, at(5, '03:40')), '2026-12-05');
  assert.equal(comingMorning(s, at(5, '11:59')), '2026-12-05');
  assert.equal(comingMorning(s, at(5, '13:00')), '2026-12-06');
});

test("a one-off dated today is today's ring: Settings changes today until it has rung, or until noon if it skips", () => {
  const later = settingsWith({ ...withWeekdays({ sat: '07:30' }), override: { date: '2026-12-05', time: '09:00' } });
  assert.equal(comingMorning(later, at(5, '08:00')), '2026-12-05');
  assert.equal(comingMorning(later, at(5, '10:00')), '2026-12-06');
  assert.equal(validateSettings(later).ok, true);
  // Skipped on Friday night for Saturday.
  const skipped = settingsWith({ ...withWeekdays({ sat: '07:30' }), override: { date: '2026-12-05', time: null } });
  assert.equal(comingMorning(skipped, at(5, '03:40')), '2026-12-05');
  assert.equal(comingMorning(skipped, at(5, '20:00')), '2026-12-06');
  assert.equal(validateSettings(skipped).ok, true);
  // Moved later this morning from 03:40, today's ring is the one that comes next.
  const moved = settingsWith({ ...withWeekdays({ sat: '07:30' }), override: { date: '2026-12-05', time: '08:15' } });
  assert.deepEqual(nextAlarm(moved, at(5, '03:40')), at(5, '08:15'));
});

test('same-day alarm when it is still ahead', () => {
  assert.deepEqual(nextAlarm(defaultSettings(), at(7, '05:00')), at(7, '06:30'));
});

test('an alarm exactly now is already past', () => {
  assert.deepEqual(nextAlarm(defaultSettings(), at(7, '06:30')), at(8, '06:30'));
});

test('skips weekdays that are off', () => {
  const s = settingsWith(withWeekdays({ tue: null }));
  assert.deepEqual(nextAlarm(s, at(7, '07:00')), at(9, '06:30'));
});

test('override with null time skips that day', () => {
  const s = settingsWith({ override: { date: '2026-12-08', time: null } });
  assert.deepEqual(nextAlarm(s, at(7, '07:00')), at(9, '06:30'));
});

test('override time wins on a day that is off', () => {
  const s = settingsWith({ ...withWeekdays({ tue: null }), override: { date: '2026-12-08', time: '09:00' } });
  assert.deepEqual(nextAlarm(s, at(7, '07:00')), at(8, '09:00'));
});

test('override in the past is ignored', () => {
  const s = settingsWith({ override: { date: '2026-12-06', time: null } });
  assert.deepEqual(nextAlarm(s, at(7, '05:00')), at(7, '06:30'));
});

test('no alarm when every weekday is off', () => {
  const off = Object.fromEntries(Object.keys(defaultSettings().weekdays).map((d) => [d, null]));
  assert.equal(nextAlarm(settingsWith({ weekdays: off }), at(7, '05:00')), null);
});

test('defaults are valid', () => {
  assert.deepEqual(validateSettings(defaultSettings()), { ok: true, value: defaultSettings() });
});

for (const [name, changes] of Object.entries({
  'single-digit hour': { reminderTime: '6:30' },
  'hour 24': { reminderTime: '24:00' },
  'unknown weekday key': { weekdays: { ...defaultSettings().weekdays, xyz: '06:30' } },
  'non-string cameraMatch': { cameraMatch: 5 },
  'non-string name': { name: 5 },
  'name over 40 characters': { name: 'x'.repeat(41) },
  'bad override date': { override: { date: '2026-13-01', time: null } },
  'a switch that is not true or false': { extras: { ...defaultSettings().extras, selfie: 'yes' } },
  'an unknown switch': { extras: { ...defaultSettings().extras, snooze: false } },
  'a missing switch': { extras: { plan: false, bedtime: false, squats: false, selfie: false } },
  'no switches at all': { extras: null },
  'a plan over 120 characters': { plan: 'x'.repeat(MAX_PLAN_LENGTH + 1) },
  'a plan that is not text': { plan: 5 },
  'an alarm volume under 20%': { alarmVolume: 0.1 },
  'an alarm volume over 100%': { alarmVolume: 1.5 },
  'an alarm volume that is not a number': { alarmVolume: '1' },
  'a climb below 0': { riseSeconds: -1 },
  'a climb over 300 s': { riseSeconds: 301 },
  'a climb that is not whole': { riseSeconds: 1.5 },
  'a climb that is not a number': { riseSeconds: '60' },
  'a washroom limit under 10 min': { washroomMinutes: 9 },
  'a washroom limit over 90 min': { washroomMinutes: 91 },
  'a washroom limit that is not whole': { washroomMinutes: 1.5 },
  'a washroom limit that is not a number': { washroomMinutes: '40' },
  'a recording switch that is not true or false': { recordCamera: 'yes' },
})) {
  test(`rejects ${name}`, () => {
    assert.equal(validateSettings(settingsWith(changes)).ok, false);
  });
}

test('the alarm rings at full volume and takes a minute to climb unless changed; the limits themselves are allowed', () => {
  assert.equal(defaultSettings().alarmVolume, 1);
  assert.equal(defaultSettings().riseSeconds, 60);
  for (const [alarmVolume, riseSeconds] of [[0.2, 0], [1, 300]]) assert.equal(validateSettings(settingsWith({ alarmVolume, riseSeconds })).ok, true);
});

test('the washroom limit is 40 min unless changed, from 10 to 90 min', () => {
  assert.equal(defaultSettings().washroomMinutes, 40);
  for (const washroomMinutes of [10, 90]) assert.equal(validateSettings(settingsWith({ washroomMinutes })).ok, true);
});

test('recording the camera is on unless switched off', () => {
  assert.equal(defaultSettings().recordCamera, true);
  assert.equal(validateSettings(settingsWith({ recordCamera: false })).ok, true);
});

test('a name of up to 40 characters is accepted', () => {
  assert.equal(validateSettings(settingsWith({ name: 'x'.repeat(40) })).ok, true);
});

test('rejects non-objects', () => {
  assert.equal(validateSettings(null).ok, false);
});

test('every morning extra is off by default, and there is no plan', () => {
  assert.deepEqual(defaultSettings().extras, { plan: false, bedtime: false, squats: false, selfie: false, voice: false });
  assert.equal(defaultSettings().plan, '');
});

test('a plan of up to 120 characters and any switch turned on are accepted', () => {
  const extras = { plan: true, bedtime: true, squats: true, selfie: true, voice: true };
  assert.equal(validateSettings(settingsWith({ extras, plan: 'x'.repeat(MAX_PLAN_LENGTH) })).ok, true);
});

test('bedtime is 8 h of sleep and 15 min to wind down before the ring, across midnight too', () => {
  assert.equal(bedtimeFor(new Date(2026, 11, 4, 7, 30)), '23:15');
  assert.equal(bedtimeFor(new Date(2026, 11, 4, 9, 5)), '00:50');
});

test('the reminder is the set time, or the bedtime while bedtime from wake time is on, and none without an alarm', () => {
  const ring = new Date(2026, 11, 4, 7, 30);
  const bedtime = (on) => settingsWith({ extras: { ...defaultSettings().extras, bedtime: on } });
  assert.equal(reminderFor(bedtime(false), ring), '23:30');
  assert.equal(reminderFor(bedtime(true), ring), '23:15');
  assert.equal(reminderFor(bedtime(true), null), null);
  assert.equal(reminderFor(bedtime(false), null), null);
});
