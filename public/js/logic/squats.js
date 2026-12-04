import { classifyPerson, hipCentre, isVisible, LEFT_KNEE, RIGHT_KNEE } from './pose.js';

// Both are geometric and still to be checked against live squats.
// Their standing hip height is the highest it was while standing over this long, so it follows them as they move nearer
// or farther, and a slow sink into a seat is measured against no standing height at all.
const STANDING_WINDOW_MS = 2000;
// Hips this far below standing height, in torso lengths, are the bottom of a squat. Walking, standing behind a chair and
// sitting down in a recorded room dropped them at most 0.32.
const SQUAT_DEPTH_PER_TORSO = 0.35;

// standingHips: where their hips stood over the last STANDING_WINDOW_MS, each with the torso length it was seen at.
export const startSquats = () => ({ phase: 'up', count: 0, standingHips: [] });

// A squat counts when they stand again after going deep enough with their knees in view. Losing the knees or lying
// down on the way voids it; a frame with nobody in it changes nothing. `posture` is what presence read the frame as: the
// pose alone, unsmoothed, reads a step now and then as sitting, which beside a walk's drifting hips looks like a squat.
export function countSquat(counter, pose, posture, aspect, nowMs) {
  const judged = pose && posture && classifyPerson(pose, aspect);
  if (!judged) return counter;
  const hipY = hipCentre(pose).y;
  const standingHips = counter.standingHips.filter((s) => nowMs - s.atMs <= STANDING_WINDOW_MS);
  if (posture === 'standing') {
    const count = counter.count + (counter.phase === 'down' ? 1 : 0);
    return { phase: 'up', count, standingHips: [...standingHips, { atMs: nowMs, y: hipY, torsoLength: judged.torsoLength }] };
  }
  if (posture === 'lying' || !isVisible(pose, [LEFT_KNEE, RIGHT_KNEE])) return { ...counter, phase: 'up', standingHips };
  // The picture's y grows downward, so their highest hips have the smallest y.
  const top = standingHips.reduce((high, s) => (high && high.y <= s.y ? high : s), null);
  const deep = top !== null && hipY - top.y >= SQUAT_DEPTH_PER_TORSO * top.torsoLength;
  return { ...counter, phase: deep ? 'down' : counter.phase, standingHips };
}
