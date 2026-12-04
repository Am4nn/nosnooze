import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietStep, startQuiet } from '../public/js/logic/quiet.js';
import { startRoutine } from '../public/js/logic/routine.js';
import { FULL_VOLUME, upVolume } from '../public/js/logic/volume.js';

const MIN = 60_000;
const LIMIT = 40 * MIN;
const routine = (steps, over = {}) => ({ ...startRoutine(steps, 0), ...over });
const STRETCH = [{ type: 'prompt', id: 'armsOut' }, { type: 'prompt', id: 'turnLeft' }];
const WASHROOM = [{ type: 'washroom' }, { type: 'drink' }];
const MAKE_BED = [{ type: 'makeBed' }, { type: 'drink' }];
const step = (quiet, before, after, nowMs) => quietStep(quiet, before, after, nowMs, LIMIT);

test('once up the song fades to silence within 2 s and stays there', () => {
  let level = FULL_VOLUME;
  for (let t = 0; t < 1000; t += 50) level = upVolume(level, true, 50);
  assert.ok(Math.abs(level - 0.5) < 1e-9);
  for (let t = 1000; t < 2000; t += 50) level = upVolume(level, true, 50);
  assert.equal(level, 0);
  assert.equal(upVolume(0, true, 50), 0);
  assert.deepEqual(startQuiet(5000), { on: true, why: 'up', idleSinceMs: 5000 });
});

test('a song that comes back is at full at once, with no climb', () => {
  assert.equal(upVolume(0, false, 16), FULL_VOLUME);
});

test('lying back in bed for the restart time brings the song back at once', () => {
  const rs = routine(STRETCH);
  const quiet = startQuiet(0);
  assert.equal(step(quiet, rs, { ...rs, lyingSinceMs: 10_000 }, 12_999).on, true);
  assert.deepEqual(step(quiet, rs, { ...rs, lyingSinceMs: 10_000 }, 13_000), { on: false, why: 'lying' });
});

test('standing up from the bed goes quiet again; lying on stays loud', () => {
  const inBed = routine(STRETCH, { lyingSinceMs: 0, inBed: true });
  const back = { on: false, why: 'lying' };
  assert.equal(step(back, inBed, inBed, 9000), back);
  assert.deepEqual(step(back, inBed, { ...inBed, lyingSinceMs: null, inBed: false }, 9000), { on: true, why: 'up', idleSinceMs: 9000 });
});

test('three minutes without progress bring the song back, and the next progress quiets it again', () => {
  const rs = routine(STRETCH);
  const quiet = startQuiet(0);
  assert.equal(step(quiet, rs, rs, 3 * MIN - 1), quiet);
  const back = step(quiet, rs, rs, 3 * MIN);
  assert.deepEqual(back, { on: false, why: 'stuck' });
  assert.equal(step(back, rs, rs, 10 * MIN), back);
  assert.deepEqual(step(back, rs, { ...rs, heldMs: 200 }, 10 * MIN), { on: true, why: 'progress', idleSinceMs: 10 * MIN });
});

test('progress starts the three minutes over', () => {
  const rs = routine(STRETCH);
  const held = { ...rs, heldMs: 200 };
  const quiet = step(startQuiet(0), rs, held, 2 * MIN);
  assert.equal(step(quiet, held, held, 5 * MIN - 1).on, true);
  assert.deepEqual(step(quiet, held, held, 5 * MIN), { on: false, why: 'stuck' });
});

test('away on the washroom step it stays quiet up to the limit, then the song comes back', () => {
  const rs = routine(WASHROOM);
  const away = { ...rs, awaySinceMs: MIN };
  let quiet = startQuiet(0);
  for (let t = MIN; t <= MIN + LIMIT; t += MIN) quiet = step(quiet, rs, away, t);
  assert.equal(quiet.on, true);
  const back = step(quiet, away, away, MIN + LIMIT + 1);
  assert.deepEqual(back, { on: false, why: 'washroom' });
  assert.equal(step(back, away, away, MIN + LIMIT + 10 * MIN), back);
  assert.equal(quietStep(startQuiet(0), rs, away, MIN + 30 * MIN, 20 * MIN).on, false);
});

test('back from the washroom too soon, the three minutes run from their return', () => {
  const rs = routine(WASHROOM);
  const away = { ...rs, awaySinceMs: MIN };
  const quiet = step(startQuiet(0), rs, away, 9 * MIN);
  const back = { ...rs, awayMs: 8 * MIN };
  assert.equal(step(quiet, away, back, 12 * MIN - 1).on, true);
  assert.deepEqual(step(quiet, away, back, 12 * MIN), { on: false, why: 'stuck' });
});

test('stepping away on the washroom step quiets a song that came back', () => {
  const rs = routine(WASHROOM);
  assert.equal(step({ on: false, why: 'stuck' }, rs, { ...rs, awaySinceMs: 5 * MIN }, 6 * MIN).on, true);
});

test('time out of view on any other step does count', () => {
  const rs = routine(STRETCH, { awaySinceMs: 0 });
  assert.deepEqual(step(startQuiet(0), rs, rs, 3 * MIN), { on: false, why: 'stuck' });
});

test('a finished step, a squat and the walk to the bed are progress; a swapped stretch and a restart are not', () => {
  const quiet = startQuiet(0);
  const progressed = (before, after) => step(quiet, before, after, MIN).idleSinceMs === MIN;
  const stretch = routine(STRETCH, { heldMs: 1400 });
  assert.equal(progressed(stretch, { ...stretch, index: 1, heldMs: 0 }), true);
  assert.equal(progressed(stretch, { ...stretch, heldMs: 0 }), false);
  assert.equal(progressed(stretch, { ...stretch, steps: [{ type: 'prompt', id: 'handsOnHead' }, STRETCH[1]], heldMs: 0 }), false);
  const squats = routine([{ type: 'squats', target: 10 }]);
  assert.equal(progressed(squats, { ...squats, squats: { ...squats.squats, count: 1 } }), true);
  const bed = routine(MAKE_BED);
  assert.equal(progressed(bed, { ...bed, leftDesk: true }), true);
  assert.equal(progressed(bed, { ...bed, bedVisited: true }), true);
  assert.equal(progressed({ ...bed, index: 1 }, { ...bed, index: 0, restarts: 1 }), false);
  // Stepping out of view on a stretch is no progress, or each swapped stretch would start the clock over.
  assert.equal(progressed(stretch, { ...stretch, leftDesk: true }), false);
});
