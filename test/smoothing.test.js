import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smoothPose } from '../public/js/logic/smoothing.js';

const FRAME_MS = 50;
const at = (x, y = 0.5, visibility = 0.9) => [{ x, y, visibility }];

function follow(xs) {
  let filter = null;
  return xs.map((x, i) => {
    const smoothed = smoothPose(filter, at(x), i * FRAME_MS);
    filter = smoothed.filter;
    return smoothed.pose[0].x;
  });
}

test('a new filter starts at the pose as it is', () => {
  const pose = at(0.3);
  assert.equal(smoothPose(null, pose, 0).pose, pose);
});

test('a point shaking about a still spot is steadied', () => {
  const shaking = follow(Array.from({ length: 40 }, (_, i) => 0.5 + (i % 2 ? 0.01 : -0.01)));
  const spread = Math.max(...shaking.slice(20)) - Math.min(...shaking.slice(20));
  assert.ok(spread < 0.005, `spread ${spread}`);
});

test('a point on the move is followed closely, and settles where it stops', () => {
  // Across half the picture in a second, then still.
  const xs = [...Array.from({ length: 20 }, (_, i) => 0.25 + i * 0.025), ...Array.from({ length: 20 }, () => 0.75)];
  const followed = follow(xs);
  assert.ok(xs[19] - followed[19] < 0.05, `lag ${xs[19] - followed[19]}`);
  assert.ok(0.75 - followed.at(-1) < 0.002);
});

test('visibility is passed through as it is', () => {
  const { filter } = smoothPose(null, at(0.5, 0.5, 0.9), 0);
  assert.equal(smoothPose(filter, at(0.6, 0.5, 0.2), FRAME_MS).pose[0].visibility, 0.2);
});
