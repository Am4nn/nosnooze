// Who is really in view. The pose model finds bodies where nobody is, in a rumpled bed and in an empty chair, and mostly
// sitting or lying. So a pose that is not standing counts only when it carries on from the person being followed, who
// first showed they are someone by standing for a moment or by being in the bed: a phantom appears where they are not,
// while sitting or lying down moves the hips a little at a time. Only in the bed, where they are taken to be at the
// start, does a pose count without that, and in the bed every pose must also look like a body.
import { classifyPerson, distance, hiddenLegs, hipCentre, LEFT_SHOULDER, RIGHT_SHOULDER, toFrameSpace } from './pose.js';
import { boxTouchesOutline, iou } from './room.js';
import { hipsInBed } from './routine.js';

// Hips move at most this far from one frame to the next, and this much farther for each second they go unseen, up to a
// gap after which the trail is lost. Measured in the frame (x times the aspect), so a step is a true distance.
const TRACK_STEP = 0.03;
const TRACK_SPEED_PER_S = 0.3;
const MAX_TRACK_GAP_MS = 500;
// An empty chair's phantom stands for a single frame now and then; someone who is up stands for longer.
export const UP_HOLD_MS = 1000;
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

// bedOccupied: someone is taken to be in the bed. track: the person followed: their hips and when, since when they have
// stood without a break (null while they are not standing), and whether they have shown they are someone. bodyChecks:
// whether the poses in the bed looked like a body, one entry per frame that had any, over the window; there is one bed,
// so one record.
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

const standingFirst = (a, b) => (a.state === 'standing') - (b.state === 'standing');

// The person is whoever carries on from the one followed, standing first, then closest, so a phantom passed on the way
// is not taken for them; with nobody carrying on, the largest body, standing first. up: they have stood for UP_HOLD_MS
// without a break. bedMaybeTaken: anything not standing in the bed, even a pose too unclear to judge or a person only the
// detector sees, may be them asleep. legsHidden and blockedBy only change what they are told: the detector often calls a
// chair something else.
// bedPoses, a second model's that sees someone lying down the first misses, count only when not standing in the bed.
export function seePeople(tracker, poses, { aspect, bed, objects, nowMs, bedPoses = [] }) {
  const classified = (pose) => ({ pose, posture: classifyPerson(pose, aspect) });
  const inTheBed = ({ pose, posture }) => Boolean(bed) && posture?.state !== 'standing' && hipsInBed(pose, bed);
  const postures = [...poses.map(classified), ...bedPoses.map(classified).filter(inTheBed)];
  const bedMaybeTaken = postures.some(inTheBed) || (Boolean(bed) && objects.some((o) => o.label === 'person' && boxTouchesOutline(o.box, bed)));
  const people = postures.flatMap(({ pose, posture }) => {
    if (!posture) return [];
    const space = toFrameSpace(pose, aspect);
    return [{ ...posture, person: pose, space, hips: hipCentre(space), inBed: inTheBed({ pose, posture }) }];
  });
  const inBed = people.filter((p) => p.inBed);
  const thisFrame = inBed.length ? [{ atMs: nowMs, passed: inBed.some((p) => looksLikeABody(p.space, p.torsoLength)) }] : [];
  const bodyChecks = [...tracker.bodyChecks, ...thisFrame].filter((check) => nowMs - check.atMs < BODY_WINDOW_MS);
  const bodySeen = bodyChecks.filter((check) => check.passed).length >= MIN_BODY_SHARE * bodyChecks.length;
  const { track } = tracker;
  const onTrack = (p) => continuesTrack(track, p.hips, nowMs);
  const followed = (p) => Boolean(track?.followed) && onTrack(p);
  const accepted = people.filter((p) => p.state === 'standing' || (p.inBed ? bodySeen && (tracker.bedOccupied || followed(p)) : followed(p)));
  if (!accepted.length) {
    // A dropped frame leaves the trail as it was, but a pose on it that does not count shows they are no longer standing.
    const lost = track && people.some(onTrack) ? { ...track, upSinceMs: null } : track;
    return { tracker: { ...tracker, track: lost, bodyChecks }, state: 'away', person: null, up: false, legsHidden: false, blockedBy: null, bedMaybeTaken };
  }

  const carrying = accepted.filter(onTrack);
  const chosen = carrying.length
    ? carrying.reduce((best, p) => (standingFirst(p, best) || distance(best.hips, track.hips) - distance(p.hips, track.hips)) > 0 ? p : best)
    : accepted.reduce((best, p) => (standingFirst(p, best) || p.torsoLength - best.torsoLength) > 0 ? p : best);
  const upSinceMs = chosen.state === 'standing' ? ((carrying.length ? track.upSinceMs : null) ?? nowMs) : null;
  const up = upSinceMs !== null && nowMs - upSinceMs >= UP_HOLD_MS;
  const legs = hiddenLegs(chosen.person, aspect);
  return {
    tracker: {
      // A phantom's single standing frame does not free the bed; getting up does.
      bedOccupied: chosen.inBed || (tracker.bedOccupied && !up),
      track: { hips: chosen.hips, atMs: nowMs, upSinceMs, followed: (carrying.length > 0 && track.followed) || chosen.inBed || up },
      bodyChecks,
    },
    state: chosen.state,
    person: chosen.person,
    up,
    legsHidden: Boolean(legs),
    blockedBy: legs && objects.some((o) => o.label === 'chair' && iou(o.box, legs) > 0) ? 'chair' : null,
    bedMaybeTaken,
  };
}
