import { emptyRoom } from '../public/js/logic/room.js';
import * as store from './store.js';

const ROOM_KEYS = ['bed', 'bedDetected', 'doors', 'washroom', 'moved', 'source'];
const MAX_DOORS = 8;
const MAX_TRIPS = 20;
// Normalized boxes are sums of floats, so an edge can land a hair past 1.
const EDGE_SLACK = 1e-6;

const isUnit = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
const hasKeys = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every((k) => k in value);
const isBox = (b) => hasKeys(b, ['x', 'y', 'w', 'h']) && [b.x, b.y, b.w, b.h].every(isUnit) && b.w > 0 && b.h > 0 && b.x + b.w <= 1 + EDGE_SLACK && b.y + b.h <= 1 + EDGE_SLACK;
const isSpot = (p) => p === null || (hasKeys(p, ['x', 'y']) && isUnit(p.x) && isUnit(p.y));

// A map saved before a key existed reads with that key's empty value.
export const readRoom = () => ({ ...emptyRoom(), ...store.read('room', {}) });
export const readTrips = () => store.read('room-stats', { trips: [] }).trips;

function problem(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return 'room must be an object';
  // The time stamp is the server's own, so one sent back from an earlier read is ignored.
  const { updatedAt, ...room } = input;
  if (!hasKeys(room, ROOM_KEYS)) return 'unexpected or missing room keys';
  if (![room.bed, room.bedDetected].every((b) => b === null || isBox(b))) return 'bed and bedDetected must be boxes or null';
  if (room.doors !== null && !(Array.isArray(room.doors) && room.doors.length <= MAX_DOORS && room.doors.every(isBox))) return 'doors must be a list of boxes or null';
  if (room.washroom !== null && !(Number.isInteger(room.washroom) && room.washroom >= 0 && room.washroom < (room.doors?.length ?? 0))) return 'washroom must point at a door';
  if (typeof room.moved !== 'boolean') return 'moved must be true or false';
  if (room.source !== 'auto' && room.source !== 'manual') return 'source must be auto or manual';
  return null;
}

const washroomBox = (room) => JSON.stringify(room.washroom === null ? null : room.doors[room.washroom]);

// Exits are measured against the washroom door, so a different door, or the same one after a camera move, starts them over.
export function saveRoom(input, now) {
  const error = problem(input);
  if (error) return { error };
  const room = { ...Object.fromEntries(ROOM_KEYS.map((k) => [k, input[k]])), updatedAt: now.toISOString() };
  if (washroomBox(room) !== washroomBox(readRoom())) store.write('room-stats', { trips: [] });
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
