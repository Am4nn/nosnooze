import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVolume, QUIET_VOLUME, ringingVolume, roomQuiet, standingVolume, START_VOLUME, trackAbsence } from '../public/js/logic/volume.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

const ramp = (level, standing, ms, riseMs = 60_000, every = 50) => {
  for (let t = 0; t < ms; t += every) level = nextVolume(level, standing, every, riseMs);
  return level;
};

test('while they are not standing the song rises from 40% to full over 60 s, then stays full', () => {
  near(START_VOLUME, 0.4);
  near(ramp(0.4, false, 30_000), 0.7);
  near(ramp(0.4, false, 60_000), 1);
  near(ramp(0.4, false, 90_000), 1);
});

test('standing brings it back down to 40% within 2 s, never lower', () => {
  near(ramp(1, true, 1000), 0.7);
  near(ramp(1, true, 5000), 0.4);
  near(nextVolume(0.3, true, 1000), 0.3);
});

test('quieter with each task: standing steps down from 40% before the first task to 15% after the last', () => {
  near(standingVolume(0, 6), 0.4);
  near(standingVolume(6, 6), 0.15);
  for (let done = 0; done < 6; done++) assert.ok(standingVolume(done + 1, 6) < standingVolume(done, 6), `after task ${done + 1}`);
});

test('standing lowers the song to the level it is given, and not standing still raises it to full', () => {
  const quiet = standingVolume(3, 6);
  let level = 1;
  for (let t = 0; t < 5000; t += 50) level = nextVolume(level, true, 50, 60_000, quiet);
  near(level, quiet);
  for (let t = 0; t < 75_000; t += 50) level = nextVolume(level, false, 50, 60_000, quiet);
  near(level, 1);
});

test('a page opened again mid-alarm starts where the rise would be by now, full once it has rung a minute', () => {
  near(ringingVolume(0, 60_000), 0.4);
  near(ringingVolume(30_000, 60_000), 0.7);
  near(ringingVolume(60_000, 60_000), 1);
  near(ringingVolume(20 * 60_000, 60_000), 1);
  near(ringingVolume(-5000, 60_000), 0.4);
});

test('the climb takes as long as it is given, and a climb of 0 is full at once', () => {
  near(ramp(0.4, false, 10_000, 20_000), 0.7);
  near(nextVolume(0.4, false, 50, 0), 1);
  near(ringingVolume(0, 0), 1);
});

const MIN = 60_000;
const NOBODY = { since: null, flipAt: null };
const watch = (absence, away, from, to, every = 1000) => {
  for (let t = from; t <= to; t += every) absence = trackAbsence(absence, away, t);
  return absence;
};

test('the song drops low after 45 minutes with nobody seen, and never stops', () => {
  const empty = watch(NOBODY, true, 0, 45 * MIN);
  assert.equal(roomQuiet(empty, 45 * MIN), true);
  assert.equal(roomQuiet(empty, 45 * MIN - 1), false);
  near(QUIET_VOLUME, 0.15);
});

test('a ghost or a dropped frame changes nothing: empty and seen each have to last 2 s', () => {
  let absence = watch(NOBODY, true, 0, 30 * MIN);
  absence = trackAbsence(absence, false, 30 * MIN + 500);
  absence = watch(absence, true, 30 * MIN + 1000, 45 * MIN);
  assert.equal(roomQuiet(absence, 45 * MIN), true);
  absence = watch(absence, false, 45 * MIN + 1000, 45 * MIN + 2500, 500);
  assert.equal(roomQuiet(absence, 45 * MIN + 2500), true);
  absence = trackAbsence(absence, false, 45 * MIN + 3000);
  assert.equal(roomQuiet(absence, 45 * MIN + 3000), false);
});

test('once they are seen the 45 minutes start over', () => {
  let absence = watch(NOBODY, true, 0, 44 * MIN);
  absence = watch(absence, false, 44 * MIN + 1000, 44 * MIN + 5000);
  absence = watch(absence, true, 44 * MIN + 6000, 50 * MIN);
  assert.equal(roomQuiet(absence, 50 * MIN), false);
  assert.equal(roomQuiet(absence, 89 * MIN + 6000), true);
});
