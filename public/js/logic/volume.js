// Song level as a share of the system's capped alarm volume.
export const START_VOLUME = 0.4;
export const FULL_VOLUME = 1;
const RISE_MS = 60_000;
const FALL_MS = 2_000;

// It climbs while they are not up, and standing earns quiet back quickly.
export function nextVolume(level, standing, dtMs) {
  const range = FULL_VOLUME - START_VOLUME;
  if (!standing) return Math.min(FULL_VOLUME, level + (range * dtMs) / RISE_MS);
  return level > START_VOLUME ? Math.max(START_VOLUME, level - (range * dtMs) / FALL_MS) : level;
}
