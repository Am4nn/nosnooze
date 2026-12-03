import { LYING_RESTART_MS } from './routine.js';

// A mute holds only while the routine moves; after this long without progress the songs come back.
const MUTE_STUCK_MS = 180_000;

// Offered once they are up and on the routine, and not while the routine has them back in bed.
export const muteOffered = (alarm) => alarm.stage === 'routine' && !alarm.restarted;

export const toggleMute = (mute, nowMs) => (mute.on ? { on: false } : { on: true, idleSinceMs: nowMs });

// A step finished, or the one under way moved: a hold filling, a squat counted, the walk to the bed begun.
function madeProgress(before, after) {
  const rose = (key) => after[key] && !before[key];
  return after.index > before.index || after.heldMs > before.heldMs || after.squats.count > before.squats.count || (after.steps[after.index].type === 'makeBed' && (rose('leftDesk') || rose('bedVisited')));
}

// `before` and `after` are the routine either side of one frame. Lying back in bed brings the songs back at once, the same
// signal that restarts the routine. Time out of view on the washroom step is that step being done, so it is never stuck.
export function muteStep(mute, before, after, nowMs) {
  if (!mute.on) return mute;
  if (after.lyingSinceMs !== null && nowMs - after.lyingSinceMs >= LYING_RESTART_MS) return { on: false, back: 'lying' };
  const washroomAway = after.steps[after.index].type === 'washroom' && after.awaySinceMs !== null;
  if (washroomAway || madeProgress(before, after)) return { ...mute, idleSinceMs: nowMs };
  return nowMs - mute.idleSinceMs >= MUTE_STUCK_MS ? { on: false, back: 'stuck' } : mute;
}
