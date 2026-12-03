import { test } from 'node:test';
import assert from 'node:assert/strict';
import { muteStep, toggleMute } from '../public/js/logic/mute.js';
import { startRoutine } from '../public/js/logic/routine.js';

const MIN = 60_000;
const routine = (steps, over = {}) => ({ ...startRoutine(steps, 0), ...over });
const STRETCH = [{ type: 'prompt', id: 'armsOut' }, { type: 'prompt', id: 'turnLeft' }];
const WASHROOM = [{ type: 'washroom' }, { type: 'drink' }];
const MAKE_BED = [{ type: 'makeBed' }, { type: 'drink' }];

test('the button mutes and pressing it again unmutes', () => {
  const muted = toggleMute({ on: false }, 5000);
  assert.equal(muted.on, true);
  assert.deepEqual(toggleMute(muted, 6000), { on: false });
});

test('lying back in bed for the restart time unmutes at once', () => {
  const rs = routine(STRETCH);
  const mute = toggleMute({ on: false }, 0);
  assert.equal(muteStep(mute, rs, { ...rs, lyingSinceMs: 10_000 }, 12_999).on, true);
  assert.deepEqual(muteStep(mute, rs, { ...rs, lyingSinceMs: 10_000 }, 13_000), { on: false, back: 'lying' });
});

test('three minutes without progress unmutes', () => {
  const rs = routine(STRETCH);
  const mute = toggleMute({ on: false }, 0);
  assert.equal(muteStep(mute, rs, rs, 3 * MIN - 1), mute);
  assert.deepEqual(muteStep(mute, rs, rs, 3 * MIN), { on: false, back: 'stuck' });
});

test('progress starts the three minutes over', () => {
  const rs = routine(STRETCH);
  const held = { ...rs, heldMs: 200 };
  const mute = muteStep(toggleMute({ on: false }, 0), rs, held, 2 * MIN);
  assert.equal(muteStep(mute, held, held, 5 * MIN - 1).on, true);
  assert.deepEqual(muteStep(mute, held, held, 5 * MIN), { on: false, back: 'stuck' });
});

test('time out of view on the washroom step never counts as stuck', () => {
  const rs = routine(WASHROOM);
  const away = { ...rs, awaySinceMs: MIN };
  let mute = toggleMute({ on: false }, 0);
  for (let t = MIN; t <= 10 * MIN; t += MIN) mute = muteStep(mute, rs, away, t);
  assert.equal(mute.on, true);
  // Back too soon: the clock runs from their return.
  const back = { ...rs, awayMs: 9 * MIN };
  assert.equal(muteStep(mute, away, back, 13 * MIN - 1).on, true);
  assert.deepEqual(muteStep(mute, away, back, 13 * MIN), { on: false, back: 'stuck' });
});

test('time out of view on any other step does count', () => {
  const rs = routine(STRETCH, { awaySinceMs: 0 });
  assert.deepEqual(muteStep(toggleMute({ on: false }, 0), rs, rs, 3 * MIN), { on: false, back: 'stuck' });
});

test('a finished step, a squat and the walk to the bed are progress; a swapped stretch and a restart are not', () => {
  const mute = toggleMute({ on: false }, 0);
  const progressed = (before, after) => muteStep(mute, before, after, MIN).idleSinceMs === MIN;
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

test('an unmuted alarm stays as it is', () => {
  const rs = routine(STRETCH, { lyingSinceMs: 0 });
  const back = { on: false, back: 'stuck' };
  assert.equal(muteStep(back, rs, rs, 10 * MIN), back);
});
