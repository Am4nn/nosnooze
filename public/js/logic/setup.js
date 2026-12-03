// Camera setup's judgements: whether the room is empty in step 2, and the three body checks, judged by the morning's own
// rules: lying in bed, standing clear of it, and a walk out of the washroom door and back.
import { bodyCentre } from './pose.js';
import { hipsInBed, MAX_FRAME_GAP_MS, trackAway, wentThrough } from './routine.js';

// Nobody seen for this long means the room is empty, so one missed frame never counts.
export const EMPTY_MS = 1500;
// The pose model can go on seeing someone in an empty chair or a rumpled bed, so someone seen this long without standing
// is put to the local AI. On photos of the room it never saw a person in an empty room and always saw one standing, but
// missed most people lying half hidden, so it may only clear the room during setup, never decide a morning.
const ASK_AFTER_MS = 6000;
// About one answer's time, so a room it keeps finding someone in does not keep it busy.
const ASK_AGAIN_MS = 20_000;

// since: when someone not standing was first seen, with the room never empty for EMPTY_MS and nobody standing since.
// askedAt: when the question still out was asked. answeredAt: when the last answer came that did not clear the room.
// outcome: 'empty' once the local AI saw nobody, 'missing' when there is none to ask.
export const startRoomCheck = () => ({ since: null, lastSeenMs: null, askedAt: null, answeredAt: null, outcome: null });

// One frame of the empty room: whether someone counts as in view, and whether to ask the local AI now. up: they have
// stood for a moment, which a chair or a blanket never does, so they still count once the room is cleared.
export function stepRoomCheck(check, { seen, up }, nowMs) {
  if (check.outcome === 'empty') return { check, someone: up, ask: false };
  if (!seen) {
    const gone = check.since !== null && nowMs - check.lastSeenMs >= EMPTY_MS;
    return { check: gone ? { ...check, since: null } : check, someone: false, ask: false };
  }
  const since = up ? null : (check.since ?? nowMs);
  const wait = check.answeredAt === null ? ASK_AFTER_MS : ASK_AGAIN_MS;
  const ask = since !== null && check.askedAt === null && check.outcome === null && nowMs - Math.max(since, check.answeredAt ?? since) >= wait;
  return { check: { ...check, since, lastSeenMs: nowMs, askedAt: ask ? nowMs : check.askedAt }, someone: true, ask };
}

// 'empty' clears the room for the rest of the step and 'missing' stops the asking; 'someone', or no answer, asks again
// only after ASK_AGAIN_MS more of the same.
export const answerRoomCheck = (check, answer, nowMs) => ({ ...check, askedAt: null, answeredAt: nowMs, outcome: answer === 'empty' || answer === 'missing' ? answer : null });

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
