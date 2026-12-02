import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROMPTS } from '../public/js/logic/gestures.js';
import { body, widen, SHOULDER_WIDTH, WIDE } from './helpers/body.js';

const check = (id, person, aspect) => PROMPTS.find((p) => p.id === id).check(person, SHOULDER_WIDTH, aspect);
const profile = (noseX) => body({ 11: { x: 0.51 }, 12: { x: 0.49 }, 0: { x: noseX } });
// Elbows bent out wide, each wrist on its own hip.
const ON_HIPS = { 13: { x: 0.65, y: 0.38 }, 14: { x: 0.35, y: 0.38 }, 15: { x: 0.56, y: 0.49 }, 16: { x: 0.44, y: 0.49 } };
// Wrists just above the eyes and close to the face.
const ON_HEAD = { 2: { x: 0.52, y: 0.13 }, 5: { x: 0.48, y: 0.13 }, 13: { x: 0.68, y: 0.12 }, 14: { x: 0.32, y: 0.12 }, 15: { x: 0.55, y: 0.09 }, 16: { x: 0.45, y: 0.09 } };

test('prompt ids are the six gestures that fit a head-to-feet frame', () => {
  assert.deepEqual(PROMPTS.map((p) => p.id), ['armsOut', 'handsOnHips', 'handsOnHead', 'turnLeft', 'turnRight', 'stepBack']);
  assert.ok(PROMPTS.every((p) => p.text.length > 0));
});

test('hands on hips needs each wrist on its own hip with the elbows out', () => {
  assert.equal(check('handsOnHips', body(ON_HIPS)), true);
  assert.equal(check('handsOnHips', body({ ...ON_HIPS, 13: { x: 0.56, y: 0.38 }, 14: { x: 0.44, y: 0.38 } })), false);
  assert.equal(check('handsOnHips', body({ ...ON_HIPS, 15: { x: 0.7, y: 0.25 } })), false);
  assert.equal(check('handsOnHips', body({ ...ON_HIPS, 15: { x: 0.46, y: 0.49 }, 16: { x: 0.54, y: 0.49 } })), false);
  assert.equal(check('handsOnHips', body({ ...ON_HIPS, 14: { x: 0.35, y: 0.38, visibility: 0.1 } })), false);
  assert.equal(check('handsOnHips', body()), false);
});

test('a body turned side-on with its arms hanging is not hands on hips', () => {
  const sideOn = { 11: { x: 0.51 }, 12: { x: 0.49 }, 13: { x: 0.53, y: 0.38 }, 14: { x: 0.47, y: 0.38 }, 15: { x: 0.55, y: 0.49 }, 16: { x: 0.45, y: 0.49 } };
  assert.equal(check('handsOnHips', body(sideOn)), false);
});

// A front-facing body of size s around a shoulder line at y 0.3; the person's left has the larger x.
function sized(s, { elbowOut, wristOut, wristY }) {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  const at = (i, dx, dy) => (pose[i] = { x: 0.5 + dx * s, y: 0.3 + dy * s, visibility: 0.9 });
  at(0, 0, -0.5); at(2, 0.12, -0.6); at(5, -0.12, -0.6);
  at(11, 0.5, 0); at(12, -0.5, 0);
  at(13, elbowOut, 0.85); at(14, -elbowOut, 0.85);
  at(15, wristOut, wristY); at(16, -wristOut, wristY);
  at(23, 0.38, 1.4); at(24, -0.38, 1.4);
  at(25, 0.38, 2.6); at(26, -0.38, 2.6);
  return pose;
}
const HANGING = { elbowOut: 0.58, wristOut: 0.6, wristY: 1.55 };
const HANGING_WIDE = { elbowOut: 0.65, wristOut: 0.6, wristY: 1.55 };
const HIPS_AT = { elbowOut: 1, wristOut: 0.45, wristY: 1.3 };

test('hanging arms are never hands on hips, however much bigger they are than at the start of the step', () => {
  for (const k of [1, 1.25, 1.5, 1.8]) {
    const baseline = 0.1 / k;
    assert.equal(PROMPTS.find((p) => p.id === 'handsOnHips').check(sized(0.1, HANGING), baseline, 1), false, `k=${k}`);
    assert.equal(PROMPTS.find((p) => p.id === 'handsOnHips').check(sized(0.1, HANGING_WIDE), baseline, 1), false, `wide k=${k}`);
  }
});

test('hands on hips holds at any size in the frame', () => {
  for (const s of [0.05, 0.1, 0.15, 0.2]) assert.equal(PROMPTS.find((p) => p.id === 'handsOnHips').check(sized(s, HIPS_AT), 0.1, 1), true, `s=${s}`);
});

test('hands on head needs both wrists at eye height or above and close to the head', () => {
  assert.equal(check('handsOnHead', body(ON_HEAD)), true);
  assert.equal(check('handsOnHead', body({ ...ON_HEAD, 15: { x: 0.56, y: 0 }, 16: { x: 0.44, y: 0 } })), false);
  assert.equal(check('handsOnHead', body({ ...ON_HEAD, 15: { x: 0.53, y: 0.3 }, 16: { x: 0.47, y: 0.3 } })), false);
  assert.equal(check('handsOnHead', body({ ...ON_HEAD, 16: { x: 0.42, y: 0.5 } })), false);
  assert.equal(check('handsOnHead', body({ ...ON_HEAD, 15: { x: 0.55, y: 0.09, visibility: 0.1 } })), false);
  assert.equal(check('handsOnHead', body(ON_HIPS)), false);
  assert.equal(check('handsOnHips', body(ON_HEAD)), false);
});

test('arms out needs both wrists at shoulder height and far apart', () => {
  const out = { 15: { x: 0.7, y: 0.25 }, 16: { x: 0.3, y: 0.25 } };
  assert.equal(check('armsOut', body(out)), true);
  assert.equal(check('armsOut', body({ ...out, 15: { x: 0.7, y: 0.5 } })), false);
  assert.equal(check('armsOut', body({ 15: { x: 0.58, y: 0.25 }, 16: { x: 0.42, y: 0.25 } })), false);
  assert.equal(check('armsOut', body()), false);
});

test('turning left puts the nose toward the left side with narrow shoulders', () => {
  assert.equal(check('turnLeft', profile(0.53)), true);
  assert.equal(check('turnLeft', profile(0.47)), false);
  assert.equal(check('turnRight', profile(0.47)), true);
  assert.equal(check('turnRight', profile(0.53)), false);
});

test('facing the camera is neither a turn nor a step back', () => {
  assert.equal(check('turnLeft', body()), false);
  assert.equal(check('turnRight', body()), false);
  assert.equal(check('stepBack', body()), false);
});

test('a big step back still counts', () => {
  assert.equal(check('stepBack', body({ 11: { x: 0.52 }, 12: { x: 0.48 } })), true);
});

test('stepping back narrows the shoulders without turning the head', () => {
  const far = body({ 11: { x: 0.535 }, 12: { x: 0.465 } });
  assert.equal(check('stepBack', far), true);
  assert.equal(check('turnLeft', far), false);
  assert.equal(check('stepBack', profile(0.53)), false);
});

test('gestures agree in unit-square and 16:9 coordinates', () => {
  const cases = [['handsOnHips', body(ON_HIPS)], ['handsOnHead', body(ON_HEAD)], ['turnLeft', profile(0.53)], ['stepBack', body({ 11: { x: 0.535 }, 12: { x: 0.465 } })], ['armsOut', body({ 15: { x: 0.7, y: 0.25 }, 16: { x: 0.3, y: 0.25 } })]];
  for (const [id, person] of cases) assert.equal(check(id, widen(person), WIDE), check(id, person), id);
});
