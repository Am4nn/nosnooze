import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDrinking } from '../public/js/logic/drink.js';
import { body, widen, WIDE } from './helpers/body.js';

const drinker = () => body({ 16: { x: 0.45, y: 0.19 } });
const cupAt = (x, y, label = 'cup', score = 0.8) => ({ label, score, box: { x: x - 0.02, y: y - 0.02, w: 0.04, h: 0.04 } });

test('a cup at the mouth with a wrist raised is drinking', () => {
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18)]), true);
});

test('a body seen without a mouth, as the COCO model gives it, still drinks', () => {
  const noMouth = body({ 16: { x: 0.45, y: 0.19 }, 9: { visibility: 0 }, 10: { visibility: 0 } });
  assert.equal(isDrinking(noMouth, [cupAt(0.5, 0.18)]), true);
});

test('bottles and wine glasses count too', () => {
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18, 'bottle')]), true);
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18, 'wine glass')]), true);
});

test('other objects and weak detections do not', () => {
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18, 'phone')]), false);
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18, 'cup', 0.39)]), false);
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.18, 'cup', 0.4)]), true);
});

test('a cup held away from the face is not drinking', () => {
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.15 + 0.055)]), false);
  assert.equal(isDrinking(drinker(), [cupAt(0.5, 0.15 + 0.045)]), true);
});

test('a cup at the mouth with both wrists down is not drinking', () => {
  assert.equal(isDrinking(body(), [cupAt(0.5, 0.18)]), false);
});

test('no objects is not drinking', () => {
  assert.equal(isDrinking(drinker(), []), false);
});

test('distance is measured in frame space, not per-axis units', () => {
  const sideways = { label: 'cup', score: 0.8, box: { x: 0.5 + 0.06 - 0.02, y: 0.13, w: 0.04, h: 0.04 } };
  assert.equal(isDrinking(drinker(), [sideways]), false);
  const wideSideways = { ...sideways, box: { ...sideways.box, x: 0.5 + (sideways.box.x - 0.5) / WIDE, w: sideways.box.w / WIDE } };
  assert.equal(isDrinking(widen(drinker()), [wideSideways], WIDE), false);
});
