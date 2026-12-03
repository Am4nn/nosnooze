import { boxPolygon, DEFAULT_DOOR_NAME, emptyRoom, MAX_DOOR_NAME, MAX_DOORS, MAX_POINTS, outlineProblem } from '../public/js/logic/room.js';
import * as store from './store.js';

const ROOM_KEYS = ['bed', 'bedDetected', 'doors', 'washroom', 'moved', 'source', 'checkedAt'];
const MAX_TRIPS = 20;
// Normalized boxes are sums of floats, so an edge can land a hair past 1.
const EDGE_SLACK = 1e-6;

const isUnit = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
const isEdge = (v) => Number.isFinite(v) && v >= 0 && v <= 1 + EDGE_SLACK;
const hasKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every((k) => k in value);
const isBox = (b) => hasKeys(b, ['x', 'y', 'w', 'h']) && [b.x, b.y, b.w, b.h].every(isUnit) && b.w > 0 && b.h > 0 && b.x + b.w <= 1 + EDGE_SLACK && b.y + b.h <= 1 + EDGE_SLACK;
const isSpot = (p) => p === null || (hasKeys(p, ['x', 'y']) && isUnit(p.x) && isUnit(p.y));
const isOutline = (points) => Array.isArray(points) && points.length <= MAX_POINTS && points.every((p) => hasKeys(p, ['x', 'y']) && isEdge(p.x) && isEdge(p.y)) && outlineProblem(points) === null;
const isStamp = (t) => typeof t === 'string' && Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t;
const isName = (name) => typeof name === 'string' && name.length > 0 && name.length <= MAX_DOOR_NAME && name === name.trim();
const isDoor = (door) => hasKeys(door, ['points', 'name']) && isOutline(door.points) && isName(door.name);

// Maps saved before areas were outlines hold boxes, which read as their four corners.
const asOutline = (area) => (area && 'w' in area ? boxPolygon(area) : area);
const asDoor = (door) => ('w' in door ? { points: boxPolygon(door), name: DEFAULT_DOOR_NAME } : door);

// A map saved before a key existed reads with that key's empty value.
export function readRoom() {
  const room = { ...emptyRoom(), ...store.read('room', {}) };
  return { ...room, bed: asOutline(room.bed), doors: room.doors?.map(asDoor) ?? null };
}

export const readTrips = () => store.read('room-stats', { trips: [] }).trips;

function problem(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return 'room must be an object';
  // The time stamp is the server's own, so one sent back from an earlier read is ignored.
  const { updatedAt, ...room } = input;
  if (!hasKeys(room, ROOM_KEYS)) return 'unexpected or missing room keys';
  if (room.bed !== null && !isOutline(room.bed)) return `bed must be null or an outline of 3 to ${MAX_POINTS} points on the picture whose edges never cross`;
  if (room.bedDetected !== null && !isBox(room.bedDetected)) return 'bedDetected must be a box or null';
  if (room.doors !== null && !(Array.isArray(room.doors) && room.doors.length <= MAX_DOORS && room.doors.every(isDoor))) {
    return `doors must be null or a list of outlines, each with a name of up to ${MAX_DOOR_NAME} characters`;
  }
  if (room.washroom !== null && !(Number.isInteger(room.washroom) && room.washroom >= 0 && room.washroom < (room.doors?.length ?? 0))) return 'washroom must point at a door';
  if (typeof room.moved !== 'boolean') return 'moved must be true or false';
  if (room.source !== 'auto' && room.source !== 'manual') return 'source must be auto or manual';
  if (room.checkedAt !== null && !isStamp(room.checkedAt)) return 'checkedAt must be a time stamp or null';
  return null;
}

const washroomOutline = (room) => JSON.stringify(room.washroom === null ? null : room.doors[room.washroom].points);

// Exits are measured against the washroom door, so a different door, or the same one moved, starts them over; a new name
// for it does not. The in-room check was made against the bed and that door, so changing either clears it too.
export function saveRoom(input, now) {
  const error = problem(input);
  if (error) return { error };
  const room = { ...Object.fromEntries(ROOM_KEYS.map((k) => [k, input[k]])), updatedAt: now.toISOString() };
  const before = readRoom();
  if (washroomOutline(room) !== washroomOutline(before)) store.write('room-stats', { trips: [] });
  if (washroomOutline(room) !== washroomOutline(before) || JSON.stringify(room.bed) !== JSON.stringify(before.bed)) room.checkedAt = null;
  store.write('room', room);
  return { room };
}

// Only where they left and came back is kept, as numbers, to see whether their real exits match the washroom door.
export function addTrip(input) {
  if (!hasKeys(input, ['exit', 'back']) || !isSpot(input.exit) || !isSpot(input.back)) return { error: 'exit and back must be spots or null' };
  const trip = { exit: input.exit, back: input.back };
  store.write('room-stats', { trips: [...readTrips(), trip].slice(-MAX_TRIPS) });
  return { trip };
}
