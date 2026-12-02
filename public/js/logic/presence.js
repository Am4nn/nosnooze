// Who is really in view. The pose model finds bodies in a rumpled, empty bed, so a pose in the bed that is not standing
// counts only when it looks like a body and either the bed is taken already or it carries on from the person being
// followed: a phantom appears where they are not, while lying down moves the hips a little at a time.
import { classifyPerson, distance, hipCentre, LEFT_SHOULDER, RIGHT_SHOULDER, toFrameSpace } from './pose.js';
import { hipsInBed } from './routine.js';

// Hips move at most this far from one frame to the next, and this much farther for each second they go unseen, up to a
// gap after which the trail is lost. Measured in the frame (x times the aspect), so a step is a true distance.
const TRACK_STEP = 0.03;
const TRACK_SPEED_PER_S = 0.3;
const MAX_TRACK_GAP_MS = 500;
// Measured on poses from a real room: a phantom's elbows, wrists, knees and ankles are faint (mean visibility 0.52) and
// its upper arms short for its torso (0.23 of it), where someone lying in bed scores 0.76 and 0.44. Frame by frame these
// bars let through no phantom and 93% of real lying poses; judged over the window, none and all of them.
const LIMBS = [13, 14, 15, 16, 25, 26, 27, 28];
const LEFT_ELBOW = 13;
const RIGHT_ELBOW = 14;
const MIN_LIMB_VISIBILITY = 0.6;
const MIN_UPPER_ARM_PER_TORSO = 0.28;
const BODY_WINDOW_MS = 500;
const MIN_BODY_SHARE = 0.5;

// bedOccupied: someone is taken to be in the bed. track: the hips of the person last chosen, and when. bodyChecks: whether
// the poses in the bed looked like a body, one entry per frame that had any, over the window; there is one bed, so one record.
export const startPresence = (bedOccupied) => ({ bedOccupied, track: null, bodyChecks: [] });

function looksLikeABody(space, torsoLength) {
  const limbVisibility = LIMBS.reduce((sum, i) => sum + space[i].visibility, 0) / LIMBS.length;
  const upperArm = (distance(space[LEFT_SHOULDER], space[LEFT_ELBOW]) + distance(space[RIGHT_SHOULDER], space[RIGHT_ELBOW])) / 2;
  return limbVisibility >= MIN_LIMB_VISIBILITY && upperArm >= MIN_UPPER_ARM_PER_TORSO * torsoLength;
}

function continuesTrack(track, hips, nowMs) {
  const gapMs = track ? nowMs - track.atMs : Infinity;
  return gapMs <= MAX_TRACK_GAP_MS && distance(hips, track.hips) <= TRACK_STEP + (TRACK_SPEED_PER_S * gapMs) / 1000;
}

// The largest accepted body is the person. With no bed to go by, nothing is dropped.
export function seePeople(tracker, poses, { aspect, bed, nowMs }) {
  const people = poses.flatMap((pose) => {
    const seen = classifyPerson(pose, aspect);
    if (!seen) return [];
    const space = toFrameSpace(pose, aspect);
    return [{ ...seen, person: pose, space, hips: hipCentre(space), inBed: Boolean(bed) && seen.state !== 'standing' && hipsInBed(pose, bed) }];
  });
  const inBed = people.filter((p) => p.inBed);
  const thisFrame = inBed.length ? [{ atMs: nowMs, passed: inBed.some((p) => looksLikeABody(p.space, p.torsoLength)) }] : [];
  const bodyChecks = [...tracker.bodyChecks, ...thisFrame].filter((check) => nowMs - check.atMs < BODY_WINDOW_MS);
  const bodySeen = bodyChecks.filter((check) => check.passed).length >= MIN_BODY_SHARE * bodyChecks.length;
  const accepted = people.filter((p) => !p.inBed || (bodySeen && (tracker.bedOccupied || continuesTrack(tracker.track, p.hips, nowMs))));
  if (!accepted.length) return { tracker: { ...tracker, bodyChecks }, state: 'away', person: null };

  const chosen = accepted.reduce((largest, p) => (p.torsoLength > largest.torsoLength ? p : largest));
  const bedOccupied = chosen.inBed || (tracker.bedOccupied && chosen.state !== 'standing');
  return { tracker: { bedOccupied, track: { hips: chosen.hips, atMs: nowMs }, bodyChecks }, state: chosen.state, person: chosen.person };
}
