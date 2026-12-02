// The room map: boxes {x, y, w, h} normalized 0..1 in the camera's own, unmirrored frame. No picture is ever kept.

// The detector's bed box shifts a little from run to run. Less overlap than this, or a centre this far off, means the
// camera itself moved; the shift is kept under the door margin, so a stale door is never trusted.
const MOVED_IOU = 0.7;
const MOVED_SHIFT = 0.06;
// Two door centres closer than this can swap places between detections, so their order says nothing.
const ORDER_MIN_GAP = 0.05;
// Each new bed detection moves the kept box this share of the way, which evens out the detector's jitter.
const BED_BLEND = 0.3;
// Enough blended detections to trust the bed box.
export const BED_SAMPLES = 4;
// Their last spot before vanishing is often a step short of the door, as the pose is lost while they turn into it.
export const DOOR_MARGIN = 0.08;

// bed is the box the routine uses, which they may have placed by hand; bedDetected is the detector's last box, the
// reference a move is judged against.
export const emptyRoom = () => ({ bed: null, bedDetected: null, doors: null, washroom: null, moved: false, source: 'auto', updatedAt: null });

const area = (b) => b.w * b.h;
const centreX = (b) => b.x + b.w / 2;
const centreY = (b) => b.y + b.h / 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const overlap = w > 0 && h > 0 ? w * h : 0;
  return overlap / (area(a) + area(b) - overlap);
}

export const moved = (oldBed, newBed) =>
  Boolean(oldBed && newBed) && (iou(oldBed, newBed) < MOVED_IOU || Math.hypot(centreX(oldBed) - centreX(newBed), centreY(oldBed) - centreY(newBed)) > MOVED_SHIFT);

export const nearBox = (point, box, margin) =>
  Boolean(point) && point.x >= box.x - margin && point.x <= box.x + box.w + margin && point.y >= box.y - margin && point.y <= box.y + box.h + margin;

// Doors keep their left-to-right order when the camera shifts, so the washroom door keeps its place in that order.
export function carryWashroom(oldDoors, newDoors, index) {
  if (index === null || !oldDoors || oldDoors.length !== newDoors.length) return null;
  const order = newDoors.map((door, i) => [centreX(door), i]).sort((a, b) => a[0] - b[0]);
  if (order.some(([x], i) => i > 0 && x - order[i - 1][0] < ORDER_MIN_GAP)) return null;
  const place = oldDoors.filter((door) => centreX(door) < centreX(oldDoors[index])).length;
  return order[place][1];
}

// Camera setup refreshes the bed. A bed they placed by hand is kept while the camera stays put; after a move no box from
// the old view can be right, so the whole map is found again.
export function withDetectedBed(room, detected) {
  const shifted = moved(room.bedDetected, detected);
  const keep = room.source === 'manual' && room.bed && !shifted;
  return { ...room, bed: keep ? room.bed : detected, bedDetected: detected, moved: room.moved || shifted, source: shifted ? 'auto' : room.source };
}

// The alarm sees the room with them in it, so it only ever flags a move and leaves the boxes to Camera setup.
export const markMoved = (room, detected) => (moved(room.bedDetected, detected) ? { ...room, moved: true } : room);

export const withDoors = (room, doors) => ({ ...room, doors, washroom: carryWashroom(room.doors, doors, room.washroom), moved: false });

// After a move the boxes are stale until found again: a stale door would make the washroom step impossible, and a stale
// bed would let them lie back down unnoticed.
export const washroomDoor = (room) => (room && !room.moved && room.washroom !== null ? room.doors[room.washroom] : null);
export const bedZone = (room) => (room && !room.moved ? room.bed : null);

const blend = (from, to) => Object.fromEntries(Object.keys(from).map((k) => [k, from[k] + (to[k] - from[k]) * BED_BLEND]));

// The detector reaches past the picture's edge for a bed it sees only in part.
function inside(b) {
  const x = clamp(b.x, 0, 1);
  const y = clamp(b.y, 0, 1);
  return { x, y, w: clamp(b.x + b.w, 0, 1) - x, h: clamp(b.y + b.h, 0, 1) - y };
}

// The detector hands back the same list until it runs again, so a list already counted is skipped.
export function smoothBed(tracker, objects) {
  if (tracker?.from === objects) return tracker;
  const seen = objects.filter((o) => o.label === 'bed').sort((a, b) => b.score - a.score)[0];
  const box = seen ? (tracker?.box ? blend(tracker.box, inside(seen.box)) : inside(seen.box)) : (tracker?.box ?? null);
  return { box, samples: (tracker?.samples ?? 0) + (seen ? 1 : 0), from: objects };
}

// The picture is shown mirrored, so a box is flipped for display and flipped back the same way.
export const mirrorBox = (b) => ({ ...b, x: 1 - b.x - b.w });

// Any smaller and a box can no longer be grabbed.
const MIN_BOX_SIDE = 0.04;

// Moves a box by a share of the picture, or with `resize` drags its lower right corner, never past the picture's edges.
export function adjustBox(b, dx, dy, resize) {
  if (resize) return { ...b, w: clamp(b.w + dx, MIN_BOX_SIDE, 1 - b.x), h: clamp(b.h + dy, MIN_BOX_SIDE, 1 - b.y) };
  return { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) };
}
