// Camera setup's three body checks, judged by the morning's own rules: lying in bed, standing clear of it, and a walk out
// of the washroom door and back.
import { bodyCentre } from './pose.js';
import { hipsInBed, MAX_FRAME_GAP_MS, trackAway, wentThrough } from './routine.js';

// Each verdict says what one frame means for a hold: 'yes' adds to it, 'away' (nobody seen, as under the covers) keeps
// it, and anything else starts it over and names why.
export function lieVerdict({ state, person }, bed) {
  if (state === 'away') return 'away';
  if (state !== 'lying') return 'up';
  return hipsInBed(person, bed) ? 'yes' : 'outside';
}

export function standVerdict({ state, person, legsHidden, blockedBy }, bed) {
  if (state === 'away') return 'away';
  if (blockedBy === 'chair') return 'chair';
  if (legsHidden) return 'legsHidden';
  if (state !== 'standing') return 'notUp';
  return bed && hipsInBed(person, bed) ? 'onBed' : 'yes';
}

export function holdFor(heldMs, verdict, dtMs) {
  if (verdict === 'yes') return heldMs + Math.min(dtMs, MAX_FRAME_GAP_MS);
  return verdict === 'away' ? heldMs : 0;
}

export const startWalk = () => ({ awaySinceMs: null, awayFlipMs: null, flipFrom: null, seenAt: null, leftDesk: false, awayMs: null, exitAt: null, backAt: null });

// A morning wants three minutes away; setup only needs them gone long enough to be sure, then back, to check the door.
export function stepWalk(walk, { state, person }, nowMs, door) {
  const next = trackAway(walk, state, nowMs, person && bodyCentre(person));
  return next.awayMs === null ? next : { ...next, through: wentThrough(next.exitAt, next.backAt, door) };
}
