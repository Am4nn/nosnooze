import { PRESENCE_DEBOUNCE_MS } from './routine.js';

// Song level as a share of the system's alarm volume.
export const START_VOLUME = 0.4;
export const FULL_VOLUME = 1;
const FALL_MS = 2_000;
// Leaving the room is no way out of the alarm: after this long with nobody seen the song only drops low, never off.
const EMPTY_ROOM_MS = 45 * 60_000;
export const QUIET_VOLUME = 0.15;

// It climbs while they are not up, and standing earns quiet back quickly.
export function nextVolume(level, standing, dtMs, riseMs) {
  const range = FULL_VOLUME - START_VOLUME;
  if (!standing) return riseMs > 0 ? Math.min(FULL_VOLUME, level + (range * dtMs) / riseMs) : FULL_VOLUME;
  return level > START_VOLUME ? Math.max(START_VOLUME, level - (range * dtMs) / FALL_MS) : level;
}

// Once they are up the song fades out within 2 s while they are on track, and comes back at full, with no climb.
export const upVolume = (level, quiet, dtMs) => (quiet ? Math.max(0, level - (FULL_VOLUME * dtMs) / FALL_MS) : FULL_VOLUME);

// A page opened again mid-alarm picks up where the rise would be by now, so reopening it never makes the song quieter.
export const ringingVolume = (ringingMs, riseMs) => nextVolume(START_VOLUME, false, Math.max(0, ringingMs), riseMs);

// `since` is when the room was last confirmed empty, `flipAt` when the opposite was first seen; either change has to
// last, so a ghost detection or a dropped frame neither starts nor ends an empty room.
export function trackAbsence(absence, away, nowMs) {
  if (away === (absence.since !== null)) return absence.flipAt === null ? absence : { ...absence, flipAt: null };
  const flipAt = absence.flipAt ?? nowMs;
  if (nowMs - flipAt < PRESENCE_DEBOUNCE_MS) return { ...absence, flipAt };
  return { since: away ? flipAt : null, flipAt: null };
}

export const roomQuiet = (absence, nowMs) => absence.since !== null && nowMs - absence.since >= EMPTY_ROOM_MS;
