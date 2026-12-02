// Below this mean brightness the pose model loses them, so the room needs a light on.
export const MIN_LIGHT = 0.12;
// A dark frame hides them, so after a short while the alarm asks for a light, and after a long one it stops waiting for it.
const DARK_HINT_MS = 5000;
const DARK_FALLBACK_MS = 60_000;
// A pose has to hold this long to tick its box, so one misread frame never does.
const CONFIRM_MS = 500;

export function meanLuminance(rgba) {
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) sum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  return sum / (rgba.length / 4) / 255;
}

// Judged on brightness alone: an empty room is not a dark one.
export const darkSince = (since, light, now) => (light >= MIN_LIGHT ? null : since ?? now);

export function darkness(since, now) {
  if (since === null) return 'lit';
  const dark = now - since;
  if (dark >= DARK_FALLBACK_MS) return 'fallback';
  return dark >= DARK_HINT_MS ? 'hint' : 'lit';
}

export const EMPTY_CHECKLIST = { state: 'away', since: 0, person: false, standing: false, lying: false, light: false };

// Poses stay ticked once seen, since they are shown one after another; light is judged live.
export function updateChecklist(list, state, light, now) {
  const since = state === list.state ? list.since : now;
  const held = now - since >= CONFIRM_MS;
  return {
    state,
    since,
    person: list.person || (held && state !== 'away'),
    standing: list.standing || (held && state === 'standing'),
    lying: list.lying || (held && state === 'lying'),
    light,
  };
}
