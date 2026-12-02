import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVolume, START_VOLUME } from '../public/js/logic/volume.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

const ramp = (level, standing, ms, every = 50) => {
  for (let t = 0; t < ms; t += every) level = nextVolume(level, standing, every);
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
