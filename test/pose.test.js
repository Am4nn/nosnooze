import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyPose } from '../public/js/logic/pose.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/poses/${name}.json`, import.meta.url), 'utf8'));

test('upright body with straight legs is standing', () => {
  const pose = fixture('standing');
  assert.deepEqual(classifyPose([pose]), { state: 'standing', person: pose });
});

test('horizontal torso is lying', () => {
  assert.equal(classifyPose([fixture('lying')]).state, 'lying');
});

test('knees bent at 90 degrees is sitting', () => {
  assert.equal(classifyPose([fixture('sitting')]).state, 'sitting');
});

test('hidden knees cannot be standing, so it is sitting', () => {
  assert.equal(classifyPose([fixture('sitting-knees-hidden')]).state, 'sitting');
});

test('no pose is away', () => {
  assert.deepEqual(classifyPose([]), { state: 'away', person: null });
});

test('the largest person wins over a small standing one', () => {
  const sitting = fixture('sitting');
  assert.deepEqual(classifyPose([fixture('standing-small'), sitting]), { state: 'sitting', person: sitting });
  assert.deepEqual(classifyPose([sitting, fixture('standing-small')]), { state: 'sitting', person: sitting });
});

const WIDE = 16 / 9;
const widen = (pose) => pose.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) / WIDE }));

test('the same body gives the same state in unit-square and 16:9 coordinates', () => {
  for (const name of ['standing', 'lying', 'sitting', 'sitting-legs-outstretched']) {
    const pose = fixture(name);
    assert.equal(classifyPose([widen(pose)], WIDE).state, classifyPose([pose]).state, name);
  }
});

test('a reclined torso is lying only once the aspect is applied', () => {
  const reclined = fixture('sitting').map((p, i) => (i === 11 || i === 12 ? { ...p, x: p.x - 0.28, y: 0.5 } : p));
  assert.equal(classifyPose([reclined]).state, 'lying');
  assert.equal(classifyPose([widen(reclined)]).state, 'sitting');
  assert.equal(classifyPose([widen(reclined)], WIDE).state, 'lying');
});

test('sitting up with legs stretched out is not standing', () => {
  assert.equal(classifyPose([fixture('sitting-legs-outstretched')]).state, 'sitting');
});

test('standing with the feet out of view is still standing', () => {
  assert.equal(classifyPose([fixture('standing-ankles-hidden')]).state, 'standing');
});

const hideAnkles = (pose) => pose.map((p, i) => (i === 27 || i === 28 ? { ...p, visibility: 0.1 } : p));

test('sitting on a chair with the feet out of view is sitting', () => {
  assert.equal(classifyPose([hideAnkles(fixture('sitting'))]).state, 'sitting');
  assert.equal(classifyPose([hideAnkles(fixture('sitting-legs-outstretched'))]).state, 'sitting');
});

test('a thigh pointing at the camera is too short to be standing', () => {
  const facing = fixture('standing-ankles-hidden').map((p, i) => (i === 25 || i === 26 ? { ...p, y: 0.53 } : p));
  assert.equal(classifyPose([facing]).state, 'sitting');
});

test('a visible ankle still has to fit a straight standing leg', () => {
  const bent = fixture('standing-ankles-hidden').map((p, i) => (i === 27 ? { ...p, x: 0.7, y: 0.75, visibility: 0.9 } : p));
  assert.equal(classifyPose([bent]).state, 'sitting');
});

test('a near profile body beats a small far upright one', () => {
  const profile = fixture('sitting-profile');
  assert.deepEqual(classifyPose([fixture('standing-small'), profile]), { state: 'sitting', person: profile });
});

test('a pose with unseen torso is ignored', () => {
  const unseen = fixture('standing').map((p) => ({ ...p, visibility: 0.1 }));
  const sitting = fixture('sitting');
  assert.deepEqual(classifyPose([unseen, sitting]), { state: 'sitting', person: sitting });
  assert.equal(classifyPose([unseen]).state, 'away');
});

test('an upside-down torso is not upright', () => {
  const flipped = fixture('standing').map((p) => ({ ...p, y: 1 - p.y }));
  assert.equal(classifyPose([flipped]).state, 'lying');
});

test('bent forward at the hips with the thighs still upright is not lying', () => {
  const bent = fixture('standing').map((p, i) => ({ ...p, ...{ 0: { x: 0.15, y: 0.55 }, 11: { x: 0.27, y: 0.5 }, 12: { x: 0.23, y: 0.5 } }[i] }));
  assert.equal(classifyPose([bent]).state, 'sitting');
  const legsHidden = bent.map((p, i) => ([25, 26, 27, 28].includes(i) ? { ...p, visibility: 0.1 } : p));
  assert.equal(classifyPose([legsHidden]).state, 'lying');
});

test('lying on the back with the knees drawn up is still lying', () => {
  const kneesUp = fixture('lying').map((p, i) => ({ ...p, ...{ 25: { x: 0.6, y: 0.4 }, 26: { x: 0.6, y: 0.5 }, 27: { x: 0.75, y: 0.55 }, 28: { x: 0.75, y: 0.65 } }[i] }));
  assert.equal(classifyPose([kneesUp]).state, 'lying');
});
