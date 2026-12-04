import { LYING_RESTART_MS } from './routine.js';

// Quiet holds only while the routine moves; after this long without progress the song comes back.
const STUCK_MS = 180_000;

export const startQuiet = (nowMs) => ({ on: true, why: 'up', idleSinceMs: nowMs });

// A step finished, or the one under way moved: a hold filling, a squat counted, the walk to the bed begun.
export function madeProgress(before, after) {
  const rose = (key) => after[key] && !before[key];
  return after.index > before.index || after.heldMs > before.heldMs || after.squats.count > before.squats.count || (after.steps[after.index].type === 'makeBed' && (rose('leftDesk') || rose('bedVisited')));
}

// Once they are up the song is quiet while the routine is on track. `before` and `after` are the routine either side of
// one frame. Lying back in bed brings the song back at once, the same signal that restarts the routine, and standing up
// from it is being up again. Time away on the washroom step is that step being done, up to `washroomMs`.
export function quietStep(quiet, before, after, nowMs, washroomMs) {
  const back = (why) => (!quiet.on && quiet.why === why ? quiet : { on: false, why });
  const awayMs = after.steps[after.index].type === 'washroom' && after.awaySinceMs !== null ? nowMs - after.awaySinceMs : null;
  if (after.lyingSinceMs !== null && nowMs - after.lyingSinceMs >= LYING_RESTART_MS) return back('lying');
  if (awayMs !== null && awayMs > washroomMs) return back('washroom');
  if (before.inBed && !after.inBed) return startQuiet(nowMs);
  if (awayMs !== null || madeProgress(before, after)) return { on: true, why: 'progress', idleSinceMs: nowMs };
  return quiet.on && nowMs - quiet.idleSinceMs >= STUCK_MS ? back('stuck') : quiet;
}
