import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBed, addDoor, deleteArea, hitTest, insertPoint, movePoint, removePoint, splitEdge } from '../public/js/logic/room-edit.js';
import { boxPolygon, emptyRoom } from '../public/js/logic/room.js';

const door = (x, name = 'Other') => ({ points: boxPolygon({ x, y: 0.2, w: 0.1, h: 0.4 }), name });
const BED = boxPolygon({ x: 0.1, y: 0.5, w: 0.4, h: 0.3 });
const room = { ...emptyRoom(), bed: BED, doors: [door(0.6, 'Balcony'), door(0.8)], washroom: 1 };
// A 1000×500 px picture: 0.01 of its width is 10 px.
const SIZE = { w: 1000, h: 500 };

test('a dragged point stays on the picture, and any change marks the map as drawn by hand', () => {
  const moved = movePoint(room, 'bed', 2, { x: 1.3, y: -0.2 });
  assert.deepEqual(moved.bed[2], { x: 1, y: 0 });
  assert.deepEqual(moved.bed.filter((_, i) => i !== 2), BED.filter((_, i) => i !== 2));
  assert.equal(moved.source, 'manual');
  assert.deepEqual(movePoint(room, 1, 0, { x: 0.75, y: 0.1 }).doors[1].points[0], { x: 0.75, y: 0.1 });
});

test('a point is added where it was clicked on an edge, up to 24 points', () => {
  const added = insertPoint(room, 0, 1, { x: 0.65, y: 0.2 });
  assert.equal(added.doors[0].points.length, 5);
  assert.deepEqual(added.doors[0].points[1], { x: 0.65, y: 0.2 });
  const full = { ...room, bed: Array.from({ length: 24 }, (_, i) => ({ x: 0.5 + 0.3 * Math.cos(i / 4), y: 0.5 + 0.3 * Math.sin(i / 4) })) };
  assert.equal(insertPoint(full, 'bed', 3, { x: 0.5, y: 0.5 }), full);
});

test('splitting an edge from the keyboard adds its midpoint right after the point, the closing edge included', () => {
  const split = splitEdge(room, 'bed', 0);
  assert.equal(split.bed.length, 5);
  assert.ok(Math.abs(split.bed[1].x - 0.3) < 1e-9 && Math.abs(split.bed[1].y - 0.5) < 1e-9);
  const closing = splitEdge(room, 'bed', 3);
  assert.ok(Math.abs(closing.bed[4].x - 0.1) < 1e-9 && Math.abs(closing.bed[4].y - 0.65) < 1e-9);
});

test('a point is removed only while three remain', () => {
  assert.deepEqual(removePoint(room, 'bed', 0).bed, BED.slice(1));
  const triangle = { ...room, bed: BED.slice(1) };
  assert.equal(removePoint(triangle, 'bed', 0), triangle);
});

test('a bed area is added only when there is none, and doors up to eight, named Other', () => {
  assert.equal(addBed(room), room);
  assert.equal(addBed({ ...room, bed: null }).bed.length, 4);
  const more = addDoor(room);
  assert.deepEqual(more.doors.at(-1).name, 'Other');
  assert.equal(more.doors.length, 3);
  assert.equal(addDoor({ ...emptyRoom() }).doors.length, 1);
  const eight = { ...room, doors: Array.from({ length: 8 }, (_, i) => door(i / 10)) };
  assert.equal(addDoor(eight), eight);
});

test('deleting a door keeps the washroom door pointing at the same door, or clears it with that door', () => {
  assert.equal(deleteArea(room, 0).washroom, 0);
  assert.deepEqual(deleteArea(room, 0).doors, [door(0.8)]);
  assert.equal(deleteArea(room, 1).washroom, null);
  assert.equal(deleteArea({ ...room, washroom: 0 }, 1).washroom, 0);
  assert.equal(deleteArea(room, 'bed').bed, null);
});

test('only the selected area offers its points and edges; elsewhere the pointer picks the area under it', () => {
  // The bed's corner (0.5, 0.5) and a door's point nearby.
  const crowded = { ...room, doors: [{ points: [{ x: 0.505, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.6, y: 0.7 }], name: 'Other' }] };
  assert.deepEqual(hitTest(crowded, { x: 0.503, y: 0.5 }, SIZE, 'bed'), { area: 'bed', point: 1 });
  assert.deepEqual(hitTest(crowded, { x: 0.503, y: 0.5 }, SIZE, 0), { area: 0, point: 0 });
  assert.equal(hitTest(crowded, { x: 0.503, y: 0.495 }, SIZE, null), null);
  assert.deepEqual(hitTest(room, { x: 0.3, y: 0.507 }, SIZE, 'bed'), { area: 'bed', edge: { index: 1, point: { x: 0.3, y: 0.5 } } });
  assert.deepEqual(hitTest(room, { x: 0.3, y: 0.52 }, SIZE, 'bed'), { area: 'bed' });
  assert.deepEqual(hitTest(room, { x: 0.3, y: 0.507 }, SIZE, 1), { area: 'bed' });
  assert.deepEqual(hitTest(room, { x: 0.85, y: 0.4 }, SIZE, null), { area: 1 });
  assert.equal(hitTest(room, { x: 0.95, y: 0.95 }, SIZE, 'bed'), null);
});
