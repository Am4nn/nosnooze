// Who is really in view. The pose model finds bodies where nobody is, in a rumpled bed and in an empty chair, and mostly
// sitting or lying. So a pose that is not standing counts only when it carries on from the person being followed, who
// first showed they are someone by standing for a moment or by being in the bed: a phantom appears where they are not,
// while sitting or lying down moves the hips a little at a time. Only in the bed, where they are taken to be at the
// start, does a pose count without that, and in the bed every pose must also look like a body. Once seen lying in the bed
// they stay there until they are seen up or sitting in it: under the covers the pose model loses them frame after frame.
import { classifyPerson, distance, hiddenLegs, hipCentre, LEFT_SHOULDER, RIGHT_SHOULDER, toFrameSpace } from './pose.js';
import { boxTouchesOutline, iou } from './room.js';
import { hipsInBed } from './routine.js';
import { smoothPose } from './smoothing.js';

// Hips move at most this far from one frame to the next, and this much farther for each second they go unseen, up to a
// gap after which the trail is lost. Measured in the frame (x times the aspect), so a step is a true distance.
const TRACK_STEP = 0.03;
const TRACK_SPEED_PER_S = 0.3;
const MAX_TRACK_GAP_MS = 500;
// An empty chair's phantom stands for a single frame now and then; someone who is up stands for longer.
export const UP_HOLD_MS = 1000;
// What they are taken to be doing changes only once the poses have said something else for this long: a dropped frame,
// one pose read sitting among standing ones or a chair's phantom standing for a frame is not a change. On recorded
// mornings 300 ms let an empty chair's phantom stand and timed an 18.6 s trip out as 19.8 s; 400 ms was no steadier.
export const MIN_HOLD_MS = 350;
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
// Lying has to be seen this long, through gaps no longer than a lost trail, before they are held in the bed: a phantom on a
// rumpled bed comes and goes, and the bed watcher's answer stands for half a second at a time.
const HOLD_AFTER_MS = 600;

// bedOccupied: someone is taken to be in the bed. track: the person followed: their hips and when, since when they have
// stood without a break (null while they are not standing), whether they have shown they are someone, and the filter
// smoothing their pose. bodyChecks: whether the poses in the bed looked like a body, one entry per frame that had any,
// over the window; there is one bed, so one record. lying: since when and until when they have been seen lying in the bed
// without a long gap. lastInBed: the pose they were last seen lying in the bed with, once that has lasted HOLD_AFTER_MS,
// kept until they are seen standing or sitting in the bed: sitting on its edge is how they leave it, bending over it to
// make it can look like lying, and a chair can stand inside the bed the detector sees. held: the state they are taken to
// be in, the pose last seen in it, and the readings of the last MIN_HOLD_MS.
export const startPresence = (bedOccupied) => ({ bedOccupied, track: null, bodyChecks: [], lying: null, lastInBed: null, held: null });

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

// `reading` is what this frame's poses say: a state and the pose it was seen in, null when nobody was. Once no reading for
// MIN_HOLD_MS has said the state held, it becomes the one said most often, the latest on a tie. Frames that found nobody
// count only after the last one that found them: between poses they are gaps, not someone gone.
function hold(held, reading, nowMs) {
  const recent = [...(held?.recent ?? []).filter((r) => nowMs - r.atMs < MIN_HOLD_MS), { ...reading, atMs: nowMs }];
  if (held && recent.some((r) => r.state === held.state)) return { ...held, person: reading.state === held.state ? reading.person : held.person, recent };
  const lastSeen = recent.findLastIndex((r) => r.person);
  const counted = recent.filter((r, i) => r.person || i > lastSeen);
  const times = (state) => counted.filter((r) => r.state === state).length;
  const next = counted.reduce((best, r) => (times(r.state) >= times(best.state) ? r : best));
  return { state: next.state, person: next.person, recent };
}

// The state held, shown with the pose seen now. Held in bed without being seen there, the pose is the one they were last
// seen lying in, to judge where they lie and not to be drawn; held otherwise on a frame that did not see them, there is none.
function shown(held, reading, unseenInBed) {
  if (held.state === 'away') return { state: 'away', person: null, unseenInBed: false };
  const inBedUnseen = held.state === 'lying' && (unseenInBed || !reading.person);
  return { state: held.state, person: reading.person ?? (inBedUnseen ? held.person : null), unseenInBed: inBedUnseen };
}

// The person is whoever carries on from the one followed, standing first, then closest, so a phantom passed on the way
// is not taken for them; with nobody carrying on, the largest body, standing first. Their posture is then judged on their
// pose smoothed with their filter, and once standing it takes a clear change to leave it; someone taken up afresh starts
// a filter of their own. Where they are, and the person returned, are as the model saw them, so the filter's lag never
// moves them. posture: what this frame read them doing, on that smoothed pose, null when it did not see them; the state
// is what they are taken to be doing, held through a moment read otherwise. up: they have stood for UP_HOLD_MS, through
// anything held for less than MIN_HOLD_MS, and this frame read them standing: a state held alone never makes them up.
// bedMaybeTaken: anything not standing in the bed, even a pose too unclear to judge or a person only the detector sees, may
// be them asleep. legsHidden and blockedBy only change what they are told: the detector often calls a chair something
// else. unseenInBed: nobody counts on this frame, so they are taken to be lying where they were last seen in the bed; the
// person is that pose, for judging where they lie, and is not to be drawn as seen.
// bedPoses, a second model's that sees someone lying down the first misses, count only when not standing in the bed.
export function seePeople(tracker, poses, { aspect, bed, objects, nowMs, bedPoses = [] }) {
  const { track, held } = tracker;
  const classified = (pose) => {
    const space = toFrameSpace(pose, aspect);
    const hips = hipCentre(space);
    return { pose, space, hips, carries: continuesTrack(track, hips, nowMs), posture: classifyPerson(pose, aspect) };
  };
  // Held standing, and read standing on more than a single frame, only the pose nearest where they were keeps the eased
  // bar of standing: a phantom beside them is judged afresh, so it never reads standing where they read sitting and takes
  // their place, and so is one that stood for a single frame.
  const fromPoses = poses.map(classified);
  const onTrail = fromPoses.filter((seen) => seen.carries);
  const stoodOn = held?.state === 'standing' && track.upSinceMs !== null && track.upSinceMs < track.atMs;
  const them = stoodOn && onTrail.length ? onTrail.reduce((best, seen) => (distance(seen.hips, track.hips) < distance(best.hips, track.hips) ? seen : best)) : null;
  const eased = (seen) => (seen === them ? { ...seen, posture: classifyPerson(seen.pose, aspect, 'standing') } : seen);
  const inTheBed = ({ pose, posture }) => Boolean(bed) && posture?.state !== 'standing' && hipsInBed(pose, bed);
  const postures = [...fromPoses.map(eased), ...bedPoses.map(classified).filter(inTheBed)];
  const bedMaybeTaken = postures.some(inTheBed) || (Boolean(bed) && objects.some((o) => o.label === 'person' && boxTouchesOutline(o.box, bed)));
  const people = postures.flatMap((seen) => (seen.posture ? [{ ...seen, ...seen.posture, person: seen.pose, inBed: inTheBed(seen) }] : []));
  const inBed = people.filter((p) => p.inBed);
  const thisFrame = inBed.length ? [{ atMs: nowMs, passed: inBed.some((p) => looksLikeABody(p.space, p.torsoLength)) }] : [];
  const bodyChecks = [...tracker.bodyChecks, ...thisFrame].filter((check) => nowMs - check.atMs < BODY_WINDOW_MS);
  const bodySeen = bodyChecks.filter((check) => check.passed).length >= MIN_BODY_SHARE * bodyChecks.length;
  const followed = (p) => Boolean(track?.followed) && p.carries;
  const accepted = people.filter((p) => p.state === 'standing' || (p.inBed ? bodySeen && (tracker.bedOccupied || followed(p)) : followed(p)));
  if (!accepted.length) {
    const { lastInBed } = tracker;
    const reading = lastInBed ? { state: 'lying', person: lastInBed } : { state: 'away', person: null };
    const nextHeld = hold(held, reading, nowMs);
    // A dropped frame leaves the trail as it was, but a pose on it that does not count ends their standing once held.
    const standingEnds = nextHeld.state !== 'standing' && people.some((p) => p.carries);
    return {
      tracker: { ...tracker, track: standingEnds ? { ...track, upSinceMs: null } : track, bodyChecks, held: nextHeld },
      ...shown(nextHeld, reading, Boolean(lastInBed)),
      posture: null,
      up: false,
      legsHidden: false,
      blockedBy: null,
      bedMaybeTaken,
    };
  }

  const carrying = accepted.filter((p) => p.carries);
  const chosen = carrying.length
    ? carrying.reduce((best, p) => (standingFirst(p, best) || distance(best.hips, track.hips) - distance(p.hips, track.hips)) > 0 ? p : best)
    : accepted.reduce((best, p) => (standingFirst(p, best) || p.torsoLength - best.torsoLength) > 0 ? p : best);
  const smoothed = smoothPose(chosen.carries ? track.filter : null, chosen.person, nowMs);
  const { state } = chosen.carries ? classifyPerson(smoothed.pose, aspect, chosen.pose === them?.pose ? 'standing' : null) : chosen;
  const reading = { state, person: chosen.person };
  const nextHeld = hold(held, reading, nowMs);
  const keptUpSince = carrying.length ? track.upSinceMs : null;
  const upSinceMs = state === 'standing' ? (keptUpSince ?? nowMs) : nextHeld.state === 'standing' ? keptUpSince : null;
  const up = state === 'standing' && nextHeld.state === 'standing' && nowMs - upSinceMs >= UP_HOLD_MS;
  const legs = hiddenLegs(chosen.person, aspect);
  // A phantom's single standing frame does not free the bed; getting up does.
  const bedOccupied = chosen.inBed || (tracker.bedOccupied && !up);
  const lyingInBed = chosen.inBed && state === 'lying';
  const lying = lyingInBed ? { sinceMs: tracker.lying && nowMs - tracker.lying.atMs <= MAX_TRACK_GAP_MS ? tracker.lying.sinceMs : nowMs, atMs: nowMs } : null;
  const keepInBed = lyingInBed && (tracker.lastInBed || nowMs - lying.sinceMs >= HOLD_AFTER_MS);
  return {
    tracker: {
      bedOccupied,
      track: { hips: chosen.hips, atMs: nowMs, upSinceMs, followed: (carrying.length > 0 && track.followed) || chosen.inBed || up, filter: smoothed.filter },
      bodyChecks,
      lying,
      lastInBed: keepInBed ? chosen.person : chosen.inBed || state === 'standing' || !bedOccupied ? null : tracker.lastInBed,
      held: nextHeld,
    },
    ...shown(nextHeld, reading, false),
    posture: state,
    up,
    legsHidden: Boolean(legs),
    blockedBy: legs && objects.some((o) => o.label === 'chair' && iou(o.box, legs) > 0) ? 'chair' : null,
    bedMaybeTaken,
  };
}
