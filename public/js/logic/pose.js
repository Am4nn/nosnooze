const MIN_VISIBILITY = 0.5;
const STANDING_MAX_TORSO_TILT_DEG = 25;
const STANDING_MIN_KNEE_ANGLE_DEG = 150;
const STANDING_MAX_LEG_TILT_DEG = 30;
const STANDING_MAX_THIGH_TILT_DEG = 30;
// A thigh pointing at the camera, as when sitting facing it, looks short and can look vertical.
const STANDING_MIN_THIGH_LENGTH_PER_TORSO = 0.5;
// Legs lying out along a bed are as straight as standing ones; only a long vertical leg is standing.
const STANDING_MIN_LEG_LENGTH_PER_TORSO = 1;
const LYING_MIN_TORSO_TILT_DEG = 60;

export const LEFT_SHOULDER = 11;
export const RIGHT_SHOULDER = 12;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;
const LEFT_KNEE = 25;
const RIGHT_KNEE = 26;
const LEFT_ANKLE = 27;
const RIGHT_ANKLE = 28;
const TORSO = [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP];

const toDegrees = (radians) => (radians * 180) / Math.PI;
export const isVisible = (pose, ids) => ids.every((i) => pose[i].visibility > MIN_VISIBILITY);
export const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Both in the camera's own normalized frame, like the room map.
export const hipCentre = (pose) => midpoint(pose[LEFT_HIP], pose[RIGHT_HIP]);

// Landmarks can lie past the picture's edge, so the centre is kept on it.
export function bodyCentre(pose) {
  const seen = pose.filter((p) => p.visibility > MIN_VISIBILITY);
  const span = (axis) => Math.min(1, Math.max(0, (Math.min(...seen.map((p) => p[axis])) + Math.max(...seen.map((p) => p[axis]))) / 2));
  return { x: span('x'), y: span('y') };
}

// Landmarks are normalized per axis, so x is stretched by the frame aspect to make distances and angles true.
export function toFrameSpace(pose, aspect) {
  return pose.map((p) => ({ x: p.x * aspect, y: p.y, visibility: p.visibility }));
}

// Zero is upright, 180 is upside down; sign is dropped.
function tiltFromUpDeg(from, to) {
  return toDegrees(Math.atan2(Math.abs(to.x - from.x), from.y - to.y));
}

function kneeAngleDeg(hip, knee, ankle) {
  const thigh = { x: hip.x - knee.x, y: hip.y - knee.y };
  const shin = { x: ankle.x - knee.x, y: ankle.y - knee.y };
  const cosine = (thigh.x * shin.x + thigh.y * shin.y) / (Math.hypot(thigh.x, thigh.y) * Math.hypot(shin.x, shin.y));
  return toDegrees(Math.acos(Math.max(-1, Math.min(1, cosine))));
}

function isStandingThigh(hip, knee, torsoLength) {
  return hip.y < knee.y && tiltFromUpDeg(knee, hip) <= STANDING_MAX_THIGH_TILT_DEG && distance(hip, knee) >= STANDING_MIN_THIGH_LENGTH_PER_TORSO * torsoLength;
}

function isStandingLeg(hip, knee, ankle, torsoLength) {
  return (
    hip.y < knee.y &&
    knee.y < ankle.y &&
    kneeAngleDeg(hip, knee, ankle) > STANDING_MIN_KNEE_ANGLE_DEG &&
    tiltFromUpDeg(ankle, hip) <= STANDING_MAX_LEG_TILT_DEG &&
    ankle.y - hip.y >= STANDING_MIN_LEG_LENGTH_PER_TORSO * torsoLength
  );
}

export function classifyPose(poses, aspect = 1) {
  const people = poses.filter((pose) => isVisible(pose, TORSO)).map((pose) => {
    const space = toFrameSpace(pose, aspect);
    const shoulders = midpoint(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]);
    const hips = midpoint(space[LEFT_HIP], space[RIGHT_HIP]);
    return { pose, space, tilt: tiltFromUpDeg(hips, shoulders), torsoLength: distance(shoulders, hips) };
  });
  if (people.length === 0) return { state: 'away', person: null };

  const { pose, space, tilt, torsoLength } = people.reduce((largest, p) => (p.torsoLength > largest.torsoLength ? p : largest));
  const legs = [[LEFT_HIP, LEFT_KNEE, LEFT_ANKLE], [RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE]];
  if (tilt > LYING_MIN_TORSO_TILT_DEG) {
    // Bending over the bed tips the torso as far as lying does, but their thighs still stand upright under them.
    const thighs = legs.filter(([hip, knee]) => isVisible(pose, [hip, knee]));
    const bent = thighs.length > 0 && thighs.every(([hip, knee]) => isStandingThigh(space[hip], space[knee], torsoLength));
    return { state: bent ? 'sitting' : 'lying', person: pose };
  }

  // Upright thighs prove standing; feet are often out of a desk camera's view, but a visible ankle must still fit a straight leg.
  const standing =
    tilt <= STANDING_MAX_TORSO_TILT_DEG &&
    legs.every(
      ([hip, knee, ankle]) =>
        isVisible(pose, [hip, knee]) &&
        isStandingThigh(space[hip], space[knee], torsoLength) &&
        (!isVisible(pose, [ankle]) || isStandingLeg(space[hip], space[knee], space[ankle], torsoLength)),
    );
  return { state: standing ? 'standing' : 'sitting', person: pose };
}
