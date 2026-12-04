import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INPUT, keepDistinct, letterbox, peopleFrom, readPeople, toLandmarks } from '../public/js/logic/yolo.js';

const CANDIDATE = 56;

// A model output in its channel-first layout, [1, 56, candidates], from candidates given in input pixels.
function output(candidates) {
  const data = new Float32Array(CANDIDATE * candidates.length);
  candidates.forEach(({ cx, cy, w, h, score, keypoints = [] }, i) => {
    const row = [cx, cy, w, h, score, ...Array.from({ length: 17 }, (_, k) => keypoints[k] ?? [0, 0, 0]).flat()];
    row.forEach((value, channel) => (data[channel * candidates.length + i] = value));
  });
  return data;
}

// Someone standing at cx, their nose above it.
const person = (cx, score) => ({ cx, cy: 192, w: 100, h: 300, score, keypoints: [[cx, 80, 0.9]] });
const box = (x0, score) => ({ score, box: { x0, y0: 0, x1: x0 + 0.1, y1: 0.4 } });

test('a 16:9 frame fills the width, centred between thin bands top and bottom', () => {
  assert.deepEqual(letterbox(1280, 720), { scale: 0.5, x: 0, y: 12, w: 640, h: 360 });
});

test('a 4:3 frame fills the height, with bands either side', () => {
  assert.deepEqual(letterbox(1280, 960), { scale: 0.4, x: 64, y: 0, w: 512, h: 384 });
});

test('a tall frame fills the height too', () => {
  assert.deepEqual(letterbox(480, 640), { scale: 0.6, x: 176, y: 0, w: 288, h: 384 });
});

test('boxes and keypoints come back in the frame, normalized, with their scores', () => {
  const nose = [320, 132, 0.9];
  const [found] = readPeople(output([{ cx: 320, cy: 192, w: 64, h: 180, score: 0.8, keypoints: [nose] }]), { width: 1280, height: 720 }, 0.5);
  assert.equal(found.score, Math.fround(0.8));
  // 180 tall at half scale is 360 frame pixels, half the frame, around a centre 12 px below the top band.
  assert.deepEqual(found.box, { x0: 0.45, y0: 0.25, x1: 0.55, y1: 0.75 });
  assert.deepEqual(found.keypoints[0], { x: 0.5, y: (132 - 12) / 0.5 / 720, score: Math.fround(0.9) });
  assert.equal(found.keypoints.length, 17);
});

test('candidates under the minimum score are dropped', () => {
  const people = readPeople(output([person(100, 0.49), person(300, 0.5), person(500, 0.33)]), INPUT, 0.5);
  assert.deepEqual(people.map((p) => p.score), [0.5]);
});

test('of boxes that overlap a lot only the best is kept, best first', () => {
  const kept = keepDistinct([box(0.11, 0.6), box(0.1, 0.9), box(0.5, 0.7)], 0.7);
  assert.deepEqual(kept.map((p) => p.score), [0.9, 0.7]);
});

test('boxes that overlap only a little are two people', () => {
  // Shifted by a third of their width: they share half of what they cover between them.
  const kept = keepDistinct([box(0.1, 0.9), box(0.1 + 0.1 / 3, 0.8)], 0.7);
  assert.equal(kept.length, 2);
});

test('the 17 COCO keypoints land in their MediaPipe slots, their scores as visibility', () => {
  const keypoints = Array.from({ length: 17 }, (_, k) => ({ x: k / 100, y: k / 50, score: k / 20 }));
  const landmarks = toLandmarks(keypoints);
  assert.equal(landmarks.length, 33);
  const slots = { 0: 0, 1: 2, 2: 5, 3: 7, 4: 8, 5: 11, 6: 12, 7: 13, 8: 14, 9: 15, 10: 16, 11: 23, 12: 24, 13: 25, 14: 26, 15: 27, 16: 28 };
  for (const [k, slot] of Object.entries(slots)) assert.deepEqual(landmarks[slot], { x: k / 100, y: k / 50, visibility: k / 20 });
});

test('the slots COCO has no keypoint for are never visible', () => {
  const landmarks = toLandmarks(Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5, score: 1 })));
  const missing = [1, 3, 4, 6, 9, 10, 17, 18, 19, 20, 21, 22, 29, 30, 31, 32];
  for (const slot of missing) assert.equal(landmarks[slot].visibility, 0, `slot ${slot}`);
});

test('people are the distinct ones at or over 0.5, best first with their scores, at most as many as asked', () => {
  const candidates = [person(100, 0.6), person(102, 0.55), person(320, 0.9), person(540, 0.7), person(500 + 40, 0.3)];
  const people = peopleFrom(output(candidates), INPUT, 2);
  assert.equal(people.length, 2);
  assert.deepEqual(people.map(({ landmarks }) => landmarks[0].x * INPUT.width), [320, 540]);
  assert.deepEqual(people.map(({ score }) => Math.round(score * 10) / 10), [0.9, 0.7]);
  const all = peopleFrom(output(candidates), INPUT, 5);
  assert.equal(all.length, 3);
});
