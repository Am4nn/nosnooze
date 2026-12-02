import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustBox, bedZone, carryWashroom, emptyRoom, iou, markMoved, mirrorBox, moved, nearBox, smoothBed, washroomDoor, withDetectedBed, withDoors } from '../public/js/logic/room.js';

const box = (x, y, w, h) => ({ x, y, w, h });
const near = (a, b) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) < 1e-9);
const BED = box(0.1, 0.5, 0.4, 0.3);
const left = box(0.05, 0.2, 0.1, 0.4);
const middle = box(0.45, 0.2, 0.1, 0.4);
const right = box(0.8, 0.2, 0.1, 0.4);
const detection = (label, b, score = 0.8) => ({ label, score, box: b });

test('iou is 1 for the same box, 0 for disjoint ones and the overlap share otherwise', () => {
  assert.ok(Math.abs(iou(BED, BED) - 1) < 1e-9);
  assert.equal(iou(left, right), 0);
  assert.ok(Math.abs(iou(box(0, 0, 0.2, 0.2), box(0.1, 0, 0.2, 0.2)) - 1 / 3) < 1e-9);
});

test('the camera moved when the detected bed overlaps its reference too little or its centre shifted too far', () => {
  assert.equal(moved(BED, box(0.12, 0.51, 0.4, 0.3)), false);
  assert.equal(moved(BED, box(0.4, 0.5, 0.4, 0.3)), true);
  assert.ok(iou(BED, box(0.17, 0.5, 0.4, 0.3)) >= 0.7);
  assert.equal(moved(BED, box(0.17, 0.5, 0.4, 0.3)), true);
  assert.equal(moved(BED, box(0, 0.4, 0.6, 0.5)), true);
  assert.equal(moved(null, BED), false);
});

test('nearBox takes the box grown by the margin on every side, and no point is near nothing', () => {
  assert.equal(nearBox({ x: 0.5, y: 0.4 }, middle, 0), true);
  assert.equal(nearBox({ x: 0.6, y: 0.4 }, middle, 0.04), false);
  assert.equal(nearBox({ x: 0.6, y: 0.4 }, middle, 0.06), true);
  assert.equal(nearBox({ x: 0.5, y: 0.65 }, middle, 0.06), true);
  assert.equal(nearBox(null, middle, 0.1), false);
});

test('the washroom door keeps its left-to-right place when the doors shift a little', () => {
  const shifted = [box(0.1, 0.2, 0.1, 0.4), box(0.5, 0.2, 0.1, 0.4), box(0.85, 0.2, 0.1, 0.4)];
  assert.equal(carryWashroom([left, middle, right], shifted, 1), 1);
  assert.equal(carryWashroom([middle, left, right], shifted, 0), 1);
});

test('the washroom door is asked again when the count changes, doors crowd together, or none was set', () => {
  assert.equal(carryWashroom([left, middle, right], [left, middle], 1), null);
  assert.equal(carryWashroom([left, middle], [box(0.4, 0.2, 0.1, 0.4), box(0.42, 0.2, 0.1, 0.4)], 1), null);
  assert.equal(carryWashroom([left, middle], [left, middle], null), null);
  assert.equal(carryWashroom(null, [left, middle], 1), null);
});

test('a detected bed fills an empty map and refreshes an automatic bed and its reference in place', () => {
  const found = withDetectedBed(emptyRoom(), BED);
  assert.deepEqual([found.bed, found.bedDetected, found.moved], [BED, BED, false]);
  const nudged = box(0.11, 0.5, 0.4, 0.3);
  const refreshed = withDetectedBed(found, nudged);
  assert.deepEqual([refreshed.bed, refreshed.bedDetected], [nudged, nudged]);
});

test('a bed they placed by hand is never replaced and never compared: moves are judged detector to detector', () => {
  const manual = { ...emptyRoom(), bed: box(0.5, 0.5, 0.3, 0.3), bedDetected: BED, source: 'manual' };
  const seen = withDetectedBed(manual, box(0.12, 0.5, 0.4, 0.3));
  assert.deepEqual(seen.bed, manual.bed);
  assert.deepEqual(seen.bedDetected, box(0.12, 0.5, 0.4, 0.3));
  assert.equal(seen.moved, false);
});

test('a detected bed far from the last detected one flags a move, and the map is found again from scratch', () => {
  const manual = { ...emptyRoom(), bed: box(0.5, 0.5, 0.3, 0.3), bedDetected: BED, doors: [left, middle], washroom: 1, source: 'manual' };
  const shifted = withDetectedBed(manual, box(0.45, 0.5, 0.4, 0.3));
  assert.equal(shifted.moved, true);
  assert.equal(shifted.source, 'auto');
  assert.deepEqual([shifted.bed, shifted.bedDetected], [box(0.45, 0.5, 0.4, 0.3), box(0.45, 0.5, 0.4, 0.3)]);
});

test('the alarm only flags a move: it never replaces the bed or its reference', () => {
  const room = { ...emptyRoom(), bed: BED, bedDetected: BED };
  assert.equal(markMoved(room, box(0.11, 0.5, 0.4, 0.3)), room);
  const flagged = markMoved(room, box(0.45, 0.5, 0.4, 0.3));
  assert.deepEqual(flagged, { ...room, moved: true });
  assert.equal(markMoved(emptyRoom(), BED).moved, false);
});

test('the routine trusts the bed box only while the camera has not moved', () => {
  const room = { ...emptyRoom(), bed: BED, bedDetected: BED };
  assert.deepEqual(bedZone(room), BED);
  assert.equal(bedZone({ ...room, moved: true }), null);
  assert.equal(bedZone(null), null);
});

test('new doors carry the washroom door and clear the moved flag', () => {
  const room = { ...emptyRoom(), bed: BED, doors: [left, middle, right], washroom: 1, moved: true };
  const found = withDoors(room, [box(0.07, 0.2, 0.1, 0.4), box(0.47, 0.2, 0.1, 0.4), box(0.82, 0.2, 0.1, 0.4)]);
  assert.equal(found.washroom, 1);
  assert.equal(found.moved, false);
  assert.equal(withDoors(room, [left]).washroom, null);
});

test('the routine only trusts a washroom door from a map the camera still matches', () => {
  const room = { ...emptyRoom(), doors: [left, middle], washroom: 1 };
  assert.deepEqual(washroomDoor(room), middle);
  assert.equal(washroomDoor({ ...room, moved: true }), null);
  assert.equal(washroomDoor({ ...room, washroom: null }), null);
  assert.equal(washroomDoor(null), null);
});

test('bed boxes are blended across fresh detections and a repeated detection list counts once', () => {
  const first = [detection('bed', BED), detection('person', left, 0.9)];
  let tracker = smoothBed(null, first);
  assert.ok(near(tracker.box, BED));
  assert.equal(tracker.samples, 1);
  assert.equal(smoothBed(tracker, first), tracker);
  tracker = smoothBed(tracker, [detection('bed', box(0.2, 0.5, 0.4, 0.3)), detection('bed', right, 0.4)]);
  assert.equal(tracker.samples, 2);
  assert.ok(near(tracker.box, box(0.13, 0.5, 0.4, 0.3)));
  const quiet = smoothBed(tracker, [detection('chair', left)]);
  assert.equal(quiet.samples, 2);
  assert.deepEqual(quiet.box, tracker.box);
});

test('a bed cut by the edge of the picture is clamped inside it', () => {
  const tracker = smoothBed(null, [detection('bed', box(-0.05, 0.7, 0.5, 0.4))]);
  assert.ok(near(tracker.box, box(0, 0.7, 0.45, 0.3)));
});

test('a box is mirrored for display and mirrored back the same way', () => {
  assert.ok(near(mirrorBox(left), box(0.85, 0.2, 0.1, 0.4)));
  assert.ok(near(mirrorBox(mirrorBox(BED)), BED));
});

test('dragging moves a box inside the picture, and its corner resizes it within the picture and above a grabbable size', () => {
  assert.ok(near(adjustBox(middle, 0.1, -0.1, false), box(0.55, 0.1, 0.1, 0.4)));
  assert.ok(near(adjustBox(middle, 0.9, 0.9, false), box(0.9, 0.6, 0.1, 0.4)));
  assert.ok(near(adjustBox(middle, -0.9, -0.9, false), box(0, 0, 0.1, 0.4)));
  assert.ok(near(adjustBox(middle, 0.1, 0.1, true), box(0.45, 0.2, 0.2, 0.5)));
  assert.ok(near(adjustBox(middle, 0.9, 0.9, true), box(0.45, 0.2, 0.55, 0.8)));
  assert.ok(near(adjustBox(middle, -0.9, -0.9, true), box(0.45, 0.2, 0.04, 0.04)));
});
