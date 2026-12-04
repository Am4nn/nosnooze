// The re-check's first look, from a normal window with the song off: someone up passes it; someone back in bed, or a
// room it cannot judge in time, takes it full screen with the song.
import { liesInBed, LYING_RESTART_MS } from './routine.js';

const STANDING_MS = 3000;
const EMPTY_BED_MS = 10_000;
export const DECIDE_WITHIN_MS = 180_000;

export const startQuickCheck = (nowMs) => ({ startedMs: nowMs, standingSince: null, emptySince: null, lyingSince: null });

// `seen` is what the latest frame showed: `state`, `person` and `bedMaybeTaken` from the presence reading, the `bed` it
// was judged in, and whether the room is `lit`. It is null while there is no recent frame, which starts every hold over.
// The bed counts as empty only where there is a bed to see, in the light, with nothing in it. Returns the check with its
// `decision` ('pass', 'escalate' or null) and `why`.
export function quickCheck(check, seen, nowMs) {
  const held = (on, since) => (on ? (since ?? nowMs) : null);
  const next = {
    ...check,
    standingSince: held(seen?.state === 'standing', check.standingSince),
    emptySince: held(Boolean(seen?.lit && seen.bed && !seen.bedMaybeTaken && seen.state !== 'lying'), check.emptySince),
    lyingSince: held(Boolean(seen) && liesInBed(seen.state, seen.person, seen.bed), check.lyingSince),
  };
  const lasted = (since, ms) => since !== null && nowMs - since >= ms;
  if (lasted(next.lyingSince, LYING_RESTART_MS)) return { ...next, decision: 'escalate', why: 'in bed' };
  if (lasted(next.standingSince, STANDING_MS)) return { ...next, decision: 'pass', why: 'standing' };
  if (lasted(next.emptySince, EMPTY_BED_MS)) return { ...next, decision: 'pass', why: 'bed empty' };
  if (nowMs - check.startedMs >= DECIDE_WITHIN_MS) return { ...next, decision: 'escalate', why: 'undecided' };
  return { ...next, decision: null, why: null };
}
