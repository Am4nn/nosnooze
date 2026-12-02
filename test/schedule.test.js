import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextAlarm, validateSettings, defaultSettings } from '../server/schedule.js';

const settingsWith = (changes) => ({ ...defaultSettings(), ...changes });
const withWeekdays = (changes) => ({ weekdays: { ...defaultSettings().weekdays, ...changes } });
// 2026-12-07 is a Monday.
const at = (day, time) => new Date(`2026-12-${String(day).padStart(2, '0')}T${time}:00`);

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
})) {
  test(`rejects ${name}`, () => {
    assert.equal(validateSettings(settingsWith(changes)).ok, false);
  });
}

test('a name of up to 40 characters is accepted', () => {
  assert.equal(validateSettings(settingsWith({ name: 'x'.repeat(40) })).ok, true);
});

test('rejects non-objects', () => {
  assert.equal(validateSettings(null).ok, false);
});
