// The morning selfie, taken in the same pose every day so the photos line up into a timelapse.
import { distance, isVisible, LEFT_SHOULDER, RIGHT_SHOULDER, toFrameSpace } from './pose.js';
import { hipsInBed } from './routine.js';

const MARK_POINTS = { nose: 0, leftShoulder: LEFT_SHOULDER, rightShoulder: RIGHT_SHOULDER };
const FACE = Object.values(MARK_POINTS);
// Each point may lie this share of the mark's shoulder width from its place: the same pose every morning, without
// asking them to hit it exactly. Geometric, and still to be checked against real mornings.
const MATCH_TOLERANCE = 0.15;
export const SELFIE_HOLD_MS = 1000;
export const SELFIE_TIMEOUT_MS = 60_000;
const MISSED_MS = 200;

// Frame space, like the routine's checks, so a wide picture does not stretch the tolerance.
export function markFrom(pose, aspect) {
  const space = toFrameSpace(pose, aspect);
  return Object.fromEntries(Object.entries(MARK_POINTS).map(([name, i]) => [name, { x: space[i].x, y: space[i].y }]));
}

// How far each point may lie from its place, in frame space.
export const matchReach = (mark) => MATCH_TOLERANCE * distance(mark.leftShoulder, mark.rightShoulder);

export function matchesMark(pose, mark, aspect) {
  if (!isVisible(pose, FACE)) return false;
  const now = markFrom(pose, aspect);
  return Object.keys(MARK_POINTS).every((name) => distance(now[name], mark[name]) <= matchReach(mark));
}

const isPoint = (p) => p !== null && typeof p === 'object' && Object.keys(p).length === 2 && Number.isFinite(p.x) && Number.isFinite(p.y);
export const isMark = (mark) =>
  mark !== null && typeof mark === 'object' && !Array.isArray(mark) && Object.keys(mark).length === FACE.length && Object.keys(MARK_POINTS).every((name) => isPoint(mark[name]));

// mark: where their nose and shoulders go, null until the first selfie sets it. hold: since when they have been in
// place, where, and when last seen there. result: 'capture' or 'timeout' once it is decided.
export const startSelfie = (mark, nowMs) => ({ mark, startedAt: nowMs, hold: null, result: null });

// Only someone standing with their hips out of the bed is ever taken. The first time any spot with the face and both
// shoulders in view will do, held still; every morning after, the first one's spot. A frame that found nobody for up to
// MISSED_MS leaves the hold as it was, since the pose model misses a frame now and then; nothing is taken on it.
export function selfieStep(selfie, obs, nowMs) {
  if (selfie.result) return selfie;
  if (nowMs - selfie.startedAt >= SELFIE_TIMEOUT_MS) return { ...selfie, hold: null, result: 'timeout' };
  if (!obs?.person && selfie.hold && nowMs - selfie.hold.seenMs <= MISSED_MS) return selfie;
  const pose = obs?.state === 'standing' && obs.person && !(obs.bed && hipsInBed(obs.person, obs.bed)) ? obs.person : null;
  const target = selfie.mark ?? selfie.hold?.mark;
  const inPlace = pose !== null && (target ? matchesMark(pose, target, obs.aspect) : isVisible(pose, FACE));
  const hold = inPlace ? { ...(selfie.hold ?? { sinceMs: nowMs, mark: markFrom(pose, obs.aspect) }), seenMs: nowMs } : null;
  return { ...selfie, hold, result: hold && nowMs - hold.sinceMs >= SELFIE_HOLD_MS ? 'capture' : null };
}
