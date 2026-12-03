// The room map: the bed and each door are outlines, polygons of {x, y} points normalized 0..1 in the camera's own,
// unmirrored frame. Only the detector's bed reference stays a box {x, y, w, h}. No picture is ever kept.

// The detector's bed box shifts a little from run to run. Less overlap than this, or a centre this far off, means the
// camera itself moved; the shift is kept under the door margin, so a stale door is never trusted.
const MOVED_IOU = 0.7;
const MOVED_SHIFT = 0.06;
// Two door centres closer than this can swap places between detections, so their order says nothing.
const ORDER_MIN_GAP = 0.05;
// A door found again with this much overlap is the same door, so it keeps its name.
const SAME_DOOR_IOU = 0.5;
// Each new bed detection moves the kept box this share of the way, which evens out the detector's jitter.
const BED_BLEND = 0.3;
// An outline enclosing less of the picture than this is flat: its points lie on one line, so nothing is ever inside it.
const MIN_AREA = 1e-4;
// Enough blended detections to trust the bed box.
export const BED_SAMPLES = 4;
// Their last spot before vanishing is often a step short of the door, as the pose is lost while they turn into it.
export const DOOR_MARGIN = 0.08;
export const MIN_POINTS = 3;
export const MAX_POINTS = 24;
export const MAX_DOORS = 8;
export const MAX_DOOR_NAME = 20;
export const DEFAULT_DOOR_NAME = 'Other';

// checkedAt is when the "You in the room" tasks last all passed on this map; any change to the bed or washroom door clears it.
// bed is the outline the routine uses, which they may have drawn by hand; bedDetected is the detector's last box, the
// reference a move is judged against. washroom is the index of the washroom door.
export const emptyRoom = () => ({ bed: null, bedDetected: null, doors: null, washroom: null, moved: false, source: 'auto', checkedAt: null, updatedAt: null });

// Whether the saved map is whole enough for setup to open on its summary.
export const roomComplete = (room) => Boolean(room.bed) && room.washroom !== null && !room.moved;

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

export const boxPolygon = (b) => [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];

function bounds(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Even-odd rule: a ray from the point crosses the outline an odd number of times only from inside.
export function insidePolygon(p, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = [points[i], points[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function closestOnSegment(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = dx || dy ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

// index is where a point added on that edge goes in the list.
export function nearestEdge(points, p) {
  return points
    .map((a, i) => {
      const point = closestOnSegment(p, a, points[(i + 1) % points.length]);
      return { index: i + 1, point, distance: Math.hypot(p.x - point.x, p.y - point.y) };
    })
    .reduce((best, edge) => (edge.distance < best.distance ? edge : best));
}

export const nearPolygon = (p, points, margin) => Boolean(p) && (insidePolygon(p, points) || nearestEdge(points, p).distance <= margin);

// Judged against the outline's bounds, which can only count more boxes as touching it, never fewer.
export const boxTouchesOutline = (box, points) => iou(box, bounds(points)) > 0;

const turn = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const segmentsCross = (a, b, c, d) => turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b);
const enclosed = (points) => Math.abs(points.reduce((sum, a, i) => sum + a.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * a.y, 0)) / 2;

// Why an outline can't be used, or null: too few points, crossing edges (inside and outside become ambiguous), or too
// thin to hold anyone. Neighbouring edges share a point, so only the others are compared.
export function outlineProblem(points) {
  const n = points.length;
  if (n < MIN_POINTS) return 'points';
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n - (i === 0 ? 1 : 0); j++) {
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return 'cross';
    }
  }
  return enclosed(points) < MIN_AREA ? 'thin' : null;
}

const doorCentreX = (door) => centreX(bounds(door.points));

// Doors keep their left-to-right order when the camera shifts, so the washroom door keeps its place in that order.
export function carryWashroom(oldDoors, newDoors, index) {
  if (index === null || !oldDoors || oldDoors.length !== newDoors.length) return null;
  const order = newDoors.map((door, i) => [doorCentreX(door), i]).sort((a, b) => a[0] - b[0]);
  if (order.some(([x], i) => i > 0 && x - order[i - 1][0] < ORDER_MIN_GAP)) return null;
  const place = oldDoors.filter((door) => doorCentreX(door) < doorCentreX(oldDoors[index])).length;
  return order[place][1];
}

// Camera setup refreshes the bed. A bed they outlined by hand is kept while the camera stays put; after a move no outline
// from the old view can be right, so the detected one replaces it. Either way the bed now matches the camera and is the
// fresh reference, so the map is trusted again.
export function withDetectedBed(room, detected) {
  const shifted = moved(room.bedDetected, detected);
  const keep = room.source === 'manual' && room.bed && !shifted;
  return { ...room, bed: keep ? room.bed : boxPolygon(detected), bedDetected: detected, moved: false, source: shifted ? 'auto' : room.source };
}

// Outlines they confirmed on the live picture match the camera, so a map flagged as moved is trusted again. With no
// detected bed to compare against, the confirmed bed outline's bounds become the reference a later move is judged by.
export const confirmOutlines = (room) => (room.moved ? { ...room, moved: false, bedDetected: room.bed && bounds(room.bed) } : room);

// The alarm sees the room with them in it, so it only ever flags a move and leaves the outlines to Camera setup.
export const markMoved = (room, detected) => (moved(room.bedDetected, detected) ? { ...room, moved: true } : room);

// The model finds doors as boxes. One found where a door was before keeps that door's name. New doors alone never clear
// a move: the bed may still be from the old view.
export function withDoors(room, boxes) {
  const nameAt = (box) => room.doors?.find((door) => iou(bounds(door.points), box) >= SAME_DOOR_IOU)?.name ?? DEFAULT_DOOR_NAME;
  const doors = boxes.map((box) => ({ points: boxPolygon(box), name: nameAt(box) }));
  return { ...room, doors, washroom: carryWashroom(room.doors, doors, room.washroom) };
}

// After a move the outlines are stale until found again: a stale door would make the washroom step impossible, and a
// stale bed would let them lie back down unnoticed.
export const washroomDoor = (room) => (room && !room.moved && room.washroom !== null ? room.doors[room.washroom].points : null);
export const bedZone = (room) => (room && !room.moved ? room.bed : null);

// Where a pose may be someone in bed: the trusted outline or, with none, the bed the detector sees now (a smoothBed record).
export const bedZoneOrSeen = (room, seen) => bedZone(room) ?? (seen?.box ? boxPolygon(seen.box) : null);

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
