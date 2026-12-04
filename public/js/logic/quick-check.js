// The re-check looks, then asks for one click on "I'm up". It first looks from a normal window with the song off: they
// count as up once seen standing or once the bed is seen empty, and lying back in bed, or a window left unanswered, takes
// it full screen with the song. There they count as up once the presence reading has them up, and stop counting once
// nobody has been seen for a while, since someone asleep out of the picture looks the same as someone up and away. Either
// way lying in the bed takes the button away at once, so a click from bed never passes.
import { liesInBed, LYING_RESTART_MS } from './routine.js';

const STANDING_MS = 3000;
const EMPTY_BED_MS = 10_000;
export const ANSWER_WITHIN_MS = 120_000;
const GONE_MS = 20_000;
// As in the morning's routine: quiet holds only so long without the one thing asked of them.
const UNCLICKED_MS = 180_000;

// `up` says how they were judged up, and is null while they are not.
export const startRecheck = (nowMs) => ({ startedMs: nowMs, standingSince: null, emptySince: null, lyingSince: null, goneSince: null, up: null, upSince: null });

const held = (on, since, nowMs) => (on ? (since ?? nowMs) : null);
const lasted = (since, ms, nowMs) => since !== null && nowMs - since >= ms;
const inBed = (seen) => Boolean(seen) && liesInBed(seen.state, seen.person, seen.bed);

// `seen` is what the latest frame showed: `state`, `person`, `up` and `bedMaybeTaken` from the presence reading, the `bed`
// it was judged in, and whether the room is `lit`. It is null while there is no recent frame, which starts every hold
// over. The bed counts as empty only where there is a bed to see, in the light, with nothing in it. Returns the check with
// its `decision` ('escalate' or null) and `why`.
export function quickCheck(check, seen, nowMs) {
  const next = {
    ...check,
    standingSince: held(seen?.state === 'standing', check.standingSince, nowMs),
    emptySince: held(Boolean(seen?.lit && seen.bed && !seen.bedMaybeTaken && seen.state !== 'lying'), check.emptySince, nowMs),
    lyingSince: held(inBed(seen), check.lyingSince, nowMs),
  };
  const judged = lasted(next.standingSince, STANDING_MS, nowMs) ? 'standing' : lasted(next.emptySince, EMPTY_BED_MS, nowMs) ? 'bed empty' : null;
  const up = next.lyingSince === null ? (check.up ?? judged) : null;
  if (lasted(next.lyingSince, LYING_RESTART_MS, nowMs)) return { ...next, up, decision: 'escalate', why: 'in bed' };
  if (nowMs - check.startedMs >= ANSWER_WITHIN_MS) return { ...next, up, decision: 'escalate', why: 'unanswered' };
  return { ...next, up, decision: null, why: null };
}

// Full screen, `seen` as for quickCheck. Nobody counts as seen with no recent frame or nobody in it; someone taken to be
// lying unseen in the bed is in bed. `songBack` says why the song should play again once it has gone quiet: lying in the
// bed long enough to count, nobody seen for a while, or no click in time.
export function escalatedCheck(check, seen, nowMs) {
  const lyingSince = held(inBed(seen), check.lyingSince, nowMs);
  const goneSince = held(!seen || seen.state === 'away', check.goneSince, nowMs);
  const gone = lasted(goneSince, GONE_MS, nowMs);
  const up = lyingSince === null && !gone ? (check.up ?? (seen?.up ? 'seen up' : null)) : null;
  const upSince = up ? (check.upSince ?? nowMs) : null;
  const backInBed = lasted(lyingSince, LYING_RESTART_MS, nowMs);
  const songBack = backInBed ? 'lying' : gone ? 'gone' : lasted(upSince, UNCLICKED_MS, nowMs) ? 'unclicked' : null;
  return { ...check, lyingSince, goneSince, up, upSince, songBack };
}
