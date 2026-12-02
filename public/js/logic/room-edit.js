// Editing the room's outlines by hand. An area is 'bed' or a door's index.
import { boxPolygon, DEFAULT_DOOR_NAME, insidePolygon, MAX_DOORS, MAX_POINTS, MIN_POINTS, nearestEdge } from './room.js';

// Where an area they add starts, ready to be dragged into place.
const NEW_BED = { x: 0.3, y: 0.55, w: 0.4, h: 0.3 };
const NEW_DOOR = { x: 0.45, y: 0.15, w: 0.1, h: 0.45 };
// Measured on screen, so a point is as easy to grab at any picture size.
const POINT_REACH_PX = 10;
const EDGE_REACH_PX = 8;

export const areaPoints = (room, area) => (area === 'bed' ? room.bed : room.doors[area].points);
// Doors come first: they are smaller and often stand over the bed's outline.
export const areasOf = (room) => [...(room.doors ?? []).map((_, i) => i), ...(room.bed ? ['bed'] : [])];

function withPoints(room, area, points) {
  if (area === 'bed') return { ...room, bed: points, source: 'manual' };
  return { ...room, doors: room.doors.map((door, i) => (i === area ? { ...door, points } : door)), source: 'manual' };
}

const onPicture = (v) => Math.min(1, Math.max(0, v));

export const movePoint = (room, area, index, p) => withPoints(room, area, areaPoints(room, area).map((q, i) => (i === index ? { x: onPicture(p.x), y: onPicture(p.y) } : q)));

export function insertPoint(room, area, index, p) {
  const points = areaPoints(room, area);
  return points.length >= MAX_POINTS ? room : withPoints(room, area, points.toSpliced(index, 0, p));
}

// The keyboard's way to add a point: the middle of the edge that leaves point index.
export function splitEdge(room, area, index) {
  const points = areaPoints(room, area);
  const [a, b] = [points[index], points[(index + 1) % points.length]];
  return insertPoint(room, area, index + 1, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

export function removePoint(room, area, index) {
  const points = areaPoints(room, area);
  return points.length <= MIN_POINTS ? room : withPoints(room, area, points.toSpliced(index, 1));
}

export const addBed = (room) => (room.bed ? room : { ...room, bed: boxPolygon(NEW_BED), source: 'manual' });

export function addDoor(room) {
  const doors = room.doors ?? [];
  return doors.length >= MAX_DOORS ? room : { ...room, doors: [...doors, { points: boxPolygon(NEW_DOOR), name: DEFAULT_DOOR_NAME }], source: 'manual' };
}

// The washroom door is an index into the doors, so removing a door before it moves it down one.
export function deleteArea(room, area) {
  if (area === 'bed') return { ...room, bed: null, source: 'manual' };
  const washroom = room.washroom === area ? null : room.washroom > area ? room.washroom - 1 : room.washroom;
  return { ...room, doors: room.doors.toSpliced(area, 1), washroom, source: 'manual' };
}

// What lies under the pointer p (in picture shares): a point of the selected area, the only one showing its points,
// then one of its edges, where a click adds a point, then the inside of any area. size is in screen pixels.
export function hitTest(room, p, size, selected) {
  const px = (q) => ({ x: q.x * size.w, y: q.y * size.h });
  const at = px(p);
  const areas = areasOf(room);
  if (areas.includes(selected)) {
    const points = areaPoints(room, selected).map(px);
    const point = points.findIndex((q) => Math.hypot(q.x - at.x, q.y - at.y) <= POINT_REACH_PX);
    if (point >= 0) return { area: selected, point };
    const edge = nearestEdge(points, at);
    if (edge.distance <= EDGE_REACH_PX) return { area: selected, edge: { index: edge.index, point: { x: edge.point.x / size.w, y: edge.point.y / size.h } } };
  }
  const area = areas.find((a) => insidePolygon(p, areaPoints(room, a)));
  return area === undefined ? null : { area };
}
