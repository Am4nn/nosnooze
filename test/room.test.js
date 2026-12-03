import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bedZone,
  bedZoneOrSeen,
  boxPolygon,
  carryWashroom,
  confirmOutlines,
  emptyRoom,
  insidePolygon,
  iou,
  markMoved,
  moved,
  nearestEdge,
  nearPolygon,
  outlineProblem,
  roomComplete,
  smoothBed,
  washroomDoor,
  withDetectedBed,
  withDoors,
} from '../public/js/logic/room.js';

const box = (x, y, w, h) => ({ x, y, w, h });
const shape = (...pairs) => pairs.map(([x, y]) => ({ x, y }));
const near = (a, b) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) < 1e-9);
const BED = box(0.1, 0.5, 0.4, 0.3);
const left = box(0.05, 0.2, 0.1, 0.4);
const middle = box(0.45, 0.2, 0.1, 0.4);
const right = box(0.8, 0.2, 0.1, 0.4);
const door = (b, name = 'Other') => ({ points: boxPolygon(b), name });
const detection = (label, b, score = 0.8) => ({ label, score, box: b });
// A bed seen in perspective, with a notch cut into its near edge.
const NOTCHED = shape([0.1, 0.4], [0.6, 0.4], [0.7, 0.8], [0.45, 0.8], [0.4, 0.6], [0.35, 0.8], [0.05, 0.8]);

test('a box becomes its four corners, clockwise from the top left', () => {
  assert.deepEqual(boxPolygon(box(0.1, 0.2, 0.3, 0.4)).map((p) => [p.x, p.y].map((v) => +v.toFixed(9))), [[0.1, 0.2], [0.4, 0.2], [0.4, 0.6], [0.1, 0.6]]);
});

test('a point is inside a polygon of any shape, and outside a notch cut into it', () => {
  assert.equal(insidePolygon({ x: 0.2, y: 0.6 }, NOTCHED), true);
  assert.equal(insidePolygon({ x: 0.6, y: 0.7 }, NOTCHED), true);
  assert.equal(insidePolygon({ x: 0.4, y: 0.75 }, NOTCHED), false);
  assert.equal(insidePolygon({ x: 0.08, y: 0.42 }, NOTCHED), false);
  assert.equal(insidePolygon({ x: 0.8, y: 0.6 }, NOTCHED), false);
});

test('a point is near an outline when it is inside or within the margin of an edge, and no point is near nothing', () => {
  const square = boxPolygon(middle);
  assert.equal(nearPolygon({ x: 0.5, y: 0.4 }, square, 0), true);
  assert.equal(nearPolygon({ x: 0.6, y: 0.4 }, square, 0.04), false);
  assert.equal(nearPolygon({ x: 0.6, y: 0.4 }, square, 0.06), true);
  assert.equal(nearPolygon({ x: 0.5, y: 0.65 }, square, 0.06), true);
  assert.equal(nearPolygon(null, square, 0.1), false);
  // 0.05 out from the slanted side of a right triangle.
  const slanted = shape([0, 0], [1, 0], [0, 1]);
  const off = { x: 0.5 + 0.05 / Math.SQRT2, y: 0.5 + 0.05 / Math.SQRT2 };
  assert.equal(nearPolygon(off, slanted, 0.04), false);
  assert.equal(nearPolygon(off, slanted, 0.06), true);
});

test('an outline needs three points, edges that never cross, and some room inside; each problem is named', () => {
  assert.equal(outlineProblem(NOTCHED), null);
  assert.equal(outlineProblem(shape([0.1, 0.1], [0.9, 0.1], [0.5, 0.9])), null);
  assert.equal(outlineProblem(shape([0.1, 0.1], [0.9, 0.9], [0.9, 0.1], [0.1, 0.9])), 'cross');
  // A point dragged across the far side of the bed.
  assert.equal(outlineProblem([...NOTCHED.slice(0, 4), { x: 0.4, y: 0.3 }, ...NOTCHED.slice(5)]), 'cross');
  assert.equal(outlineProblem(shape([0.1, 0.1], [0.5, 0.5], [0.9, 0.9])), 'thin');
  assert.equal(outlineProblem(shape([0.1, 0.1], [0.9, 0.1], [0.5, 0.1001])), 'thin');
  assert.equal(outlineProblem(shape([0.1, 0.1], [0.9, 0.1])), 'points');
});

test('the nearest edge to a point says where a new point goes and how far away it is', () => {
  const square = shape([0, 0], [1, 0], [1, 1], [0, 1]);
  const top = nearestEdge(square, { x: 0.5, y: -0.1 });
  assert.equal(top.index, 1);
  assert.ok(near(top.point, { x: 0.5, y: 0 }) && Math.abs(top.distance - 0.1) < 1e-9);
  const closing = nearestEdge(square, { x: -0.05, y: 0.3 });
  assert.equal(closing.index, 4);
  assert.ok(near(closing.point, { x: 0, y: 0.3 }));
  assert.ok(near(nearestEdge(square, { x: 1.2, y: 1.3 }).point, { x: 1, y: 1 }));
});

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

test('the washroom door keeps its left-to-right place when the doors shift a little', () => {
  const shifted = [door(box(0.1, 0.2, 0.1, 0.4)), door(box(0.5, 0.2, 0.1, 0.4)), door(box(0.85, 0.2, 0.1, 0.4))];
  assert.equal(carryWashroom([left, middle, right].map((b) => door(b)), shifted, 1), 1);
  assert.equal(carryWashroom([middle, left, right].map((b) => door(b)), shifted, 0), 1);
});

test('the washroom door is asked again when the count changes, doors crowd together, or none was set', () => {
  const doors = (...boxes) => boxes.map((b) => door(b));
  assert.equal(carryWashroom(doors(left, middle, right), doors(left, middle), 1), null);
  assert.equal(carryWashroom(doors(left, middle), doors(box(0.4, 0.2, 0.1, 0.4), box(0.42, 0.2, 0.1, 0.4)), 1), null);
  assert.equal(carryWashroom(doors(left, middle), doors(left, middle), null), null);
  assert.equal(carryWashroom(null, doors(left, middle), 1), null);
});

test('a detected bed fills an empty map as its outline and refreshes an automatic bed and its reference in place', () => {
  const found = withDetectedBed(emptyRoom(), BED);
  assert.deepEqual([found.bed, found.bedDetected, found.moved], [boxPolygon(BED), BED, false]);
  const nudged = box(0.11, 0.5, 0.4, 0.3);
  const refreshed = withDetectedBed(found, nudged);
  assert.deepEqual([refreshed.bed, refreshed.bedDetected], [boxPolygon(nudged), nudged]);
});

test('a bed they outlined by hand is never replaced and never compared: moves are judged detector to detector', () => {
  const manual = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED, source: 'manual' };
  const seen = withDetectedBed(manual, box(0.12, 0.5, 0.4, 0.3));
  assert.deepEqual(seen.bed, NOTCHED);
  assert.deepEqual(seen.bedDetected, box(0.12, 0.5, 0.4, 0.3));
  assert.equal(seen.moved, false);
});

test('after the camera moved, a detected bed replaces even an outline drawn by hand, as no outline from the old view fits', () => {
  const manual = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED, doors: [door(left), door(middle)], washroom: 1, source: 'manual' };
  const shifted = withDetectedBed(manual, box(0.45, 0.5, 0.4, 0.3));
  assert.equal(shifted.source, 'auto');
  assert.deepEqual([shifted.bed, shifted.bedDetected], [boxPolygon(box(0.45, 0.5, 0.4, 0.3)), box(0.45, 0.5, 0.4, 0.3)]);
});

test('a bed detected again in camera setup is a fresh reference, so it clears the move flag the alarm raised', () => {
  const flagged = { ...emptyRoom(), bed: boxPolygon(BED), bedDetected: BED, moved: true };
  assert.equal(withDetectedBed(flagged, box(0.45, 0.5, 0.4, 0.3)).moved, false);
  assert.equal(withDetectedBed(flagged, box(0.11, 0.5, 0.4, 0.3)).moved, false);
});

test('outlines confirmed by hand on the live picture clear the move flag, with the bed outline as the new reference', () => {
  const flagged = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED, doors: [door(middle)], washroom: 0, moved: true };
  const confirmed = confirmOutlines(flagged);
  assert.equal(confirmed.moved, false);
  assert.ok(near(confirmed.bedDetected, box(0.05, 0.4, 0.65, 0.4)));
  assert.deepEqual(washroomDoor(confirmed), boxPolygon(middle));
  assert.equal(confirmOutlines({ ...flagged, bed: null }).bedDetected, null);
});

test('confirming outlines on a camera that has not moved keeps the detector reference', () => {
  const room = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED };
  assert.equal(confirmOutlines(room), room);
});

test('the alarm only flags a move: it never replaces the bed or its reference', () => {
  const room = { ...emptyRoom(), bed: boxPolygon(BED), bedDetected: BED };
  assert.equal(markMoved(room, box(0.11, 0.5, 0.4, 0.3)), room);
  const flagged = markMoved(room, box(0.45, 0.5, 0.4, 0.3));
  assert.deepEqual(flagged, { ...room, moved: true });
  assert.equal(markMoved(emptyRoom(), BED).moved, false);
});

test('the routine trusts the bed outline only while the camera has not moved', () => {
  const room = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED };
  assert.deepEqual(bedZone(room), NOTCHED);
  assert.equal(bedZone({ ...room, moved: true }), null);
  assert.equal(bedZone(null), null);
});

test('a pose is judged against the trusted bed outline, or without one against the bed the detector sees now', () => {
  const seen = smoothBed(null, [detection('bed', box(0.25, 0.5, 0.25, 0.25))]);
  const room = { ...emptyRoom(), bed: NOTCHED, bedDetected: BED };
  assert.deepEqual(bedZoneOrSeen(room, seen), NOTCHED);
  assert.deepEqual(bedZoneOrSeen({ ...room, moved: true }, seen), boxPolygon(box(0.25, 0.5, 0.25, 0.25)));
  assert.deepEqual(bedZoneOrSeen(emptyRoom(), seen), boxPolygon(box(0.25, 0.5, 0.25, 0.25)));
  assert.equal(bedZoneOrSeen(null, smoothBed(null, [])), null);
  assert.equal(bedZoneOrSeen(null, null), null);
});

test('doors found as boxes are kept as four-point outlines named Other, and the washroom door is carried', () => {
  const room = { ...emptyRoom(), bed: boxPolygon(BED), doors: [door(left), door(middle), door(right)], washroom: 1 };
  const found = withDoors(room, [box(0.07, 0.2, 0.1, 0.4), box(0.47, 0.2, 0.1, 0.4), box(0.82, 0.2, 0.1, 0.4)]);
  assert.deepEqual(found.doors[1], { points: boxPolygon(box(0.47, 0.2, 0.1, 0.4)), name: 'Other' });
  assert.equal(found.washroom, 1);
  assert.equal(withDoors(room, [left]).washroom, null);
});

test('finding doors alone never clears the move flag: the bed from the old view is still stale', () => {
  const flagged = { ...emptyRoom(), bed: boxPolygon(BED), bedDetected: BED, moved: true };
  const found = withDoors(flagged, [middle]);
  assert.equal(found.moved, true);
  assert.equal(bedZone(found), null);
});

test('a door found again in the same place keeps its name; one found somewhere new is Other', () => {
  const room = { ...emptyRoom(), doors: [door(left, 'Balcony'), door(right, 'Storeroom')], washroom: null };
  const found = withDoors(room, [box(0.06, 0.21, 0.1, 0.4), middle, right]);
  assert.deepEqual(found.doors.map((d) => d.name), ['Balcony', 'Other', 'Storeroom']);
  assert.deepEqual(withDoors(emptyRoom(), [left]).doors.map((d) => d.name), ['Other']);
});

test('the routine only trusts a washroom door from a map the camera still matches, and uses its outline', () => {
  const room = { ...emptyRoom(), doors: [door(left), door(middle)], washroom: 1 };
  assert.deepEqual(washroomDoor(room), boxPolygon(middle));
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

test('a map is complete with a bed and a washroom door, and the camera not moved', () => {
  const full = { ...emptyRoom(), bed: boxPolygon(box(0.1, 0.5, 0.4, 0.3)), doors: [door(middle)], washroom: 0 };
  assert.equal(roomComplete(full), true);
  assert.equal(roomComplete({ ...full, washroom: null }), false);
  assert.equal(roomComplete({ ...full, bed: null }), false);
  assert.equal(roomComplete({ ...full, moved: true }), false);
  assert.equal(roomComplete(emptyRoom()), false);
});
