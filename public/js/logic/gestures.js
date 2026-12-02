import { LEFT_SHOULDER, RIGHT_SHOULDER, distance, isVisible, midpoint, toFrameSpace } from './pose.js';

const NOSE = 0;
const LEFT_EYE = 2;
const RIGHT_EYE = 5;
const LEFT_ELBOW = 13;
const RIGHT_ELBOW = 14;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;

const TURN_MAX_SHOULDER_RATIO = 0.6;
const STEP_BACK_MAX_SHOULDER_RATIO = 0.8;
const ARMS_OUT_MAX_WRIST_DROP_PER_BASELINE = 0.5;
const ARMS_OUT_MIN_SPAN_PER_BASELINE = 2;
// Hands on hips are judged against their torso in the same frame, so they hold at any distance from the camera.
const HIPS_MAX_WRIST_TO_HIP_PER_TORSO = 0.3;
// Hands on hips push each elbow well outside its wrist; hanging arms keep the two in line, whatever the angle.
const HIPS_MIN_ELBOW_OUTSIDE_WRIST_PER_TORSO = 0.15;
const HEAD_MAX_WRIST_BELOW_EYES_PER_BASELINE = 0.15;
// Close to the face rules out hands raised high above the head.
const HEAD_MAX_WRIST_TO_NOSE_PER_BASELINE = 1;
// The nose juts out ahead of the shoulder line when the body turns, and stays centred when it only gets farther away.
const TURN_MIN_NOSE_OFFSET_PER_BASELINE = 0.15;

const HEAD_AND_SHOULDERS = [NOSE, LEFT_SHOULDER, RIGHT_SHOULDER];
const ARMS_AND_HIPS = [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_ELBOW, RIGHT_ELBOW, LEFT_WRIST, RIGHT_WRIST, LEFT_HIP, RIGHT_HIP];
const FACE_AND_WRISTS = [NOSE, LEFT_EYE, RIGHT_EYE, LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_WRIST, RIGHT_WRIST];

// A landmark that is not visible fails the check; geometry runs in frame space so the camera aspect cannot skew it.
const gesture = (ids, test) => (person, baseline, aspect = 1) => isVisible(person, ids) && test(toFrameSpace(person, aspect), baseline);

const shoulderRatio = (space, baseline) => distance(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]) / baseline;
// Positive when the nose sits toward the person's own left, which has the larger x in the camera image.
const noseOffset = (space) => space[NOSE].x - midpoint(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]).x;

const turned = (sign) => (space, baseline) =>
  shoulderRatio(space, baseline) < TURN_MAX_SHOULDER_RATIO && sign * noseOffset(space) >= TURN_MIN_NOSE_OFFSET_PER_BASELINE * baseline;

const steppedBack = (space, baseline) =>
  shoulderRatio(space, baseline) < STEP_BACK_MAX_SHOULDER_RATIO && Math.abs(noseOffset(space)) < TURN_MIN_NOSE_OFFSET_PER_BASELINE * baseline;

const armsOut = (space, baseline) =>
  [LEFT_WRIST, RIGHT_WRIST].every((w) => Math.abs(space[w].y - midpoint(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]).y) <= ARMS_OUT_MAX_WRIST_DROP_PER_BASELINE * baseline) &&
  distance(space[LEFT_WRIST], space[RIGHT_WRIST]) >= ARMS_OUT_MIN_SPAN_PER_BASELINE * baseline;

// The person's left side has the larger x, so "out" is +x on the left and -x on the right.
const handsOnHips = (space) => {
  const torso = distance(midpoint(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]), midpoint(space[LEFT_HIP], space[RIGHT_HIP]));
  return (
    distance(space[LEFT_WRIST], space[LEFT_HIP]) <= HIPS_MAX_WRIST_TO_HIP_PER_TORSO * torso &&
    distance(space[RIGHT_WRIST], space[RIGHT_HIP]) <= HIPS_MAX_WRIST_TO_HIP_PER_TORSO * torso &&
    space[LEFT_ELBOW].x - space[LEFT_WRIST].x >= HIPS_MIN_ELBOW_OUTSIDE_WRIST_PER_TORSO * torso &&
    space[RIGHT_WRIST].x - space[RIGHT_ELBOW].x >= HIPS_MIN_ELBOW_OUTSIDE_WRIST_PER_TORSO * torso
  );
};

const handsOnHead = (space, baseline) => {
  const eyesY = midpoint(space[LEFT_EYE], space[RIGHT_EYE]).y;
  return [LEFT_WRIST, RIGHT_WRIST].every(
    (w) => space[w].y <= eyesY + HEAD_MAX_WRIST_BELOW_EYES_PER_BASELINE * baseline && distance(space[w], space[NOSE]) <= HEAD_MAX_WRIST_TO_NOSE_PER_BASELINE * baseline,
  );
};

export const PROMPTS = [
  { id: 'armsOut', text: 'Hold both arms straight out', check: gesture([LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_WRIST, RIGHT_WRIST], armsOut) },
  { id: 'handsOnHips', text: 'Put your hands on your hips', check: gesture(ARMS_AND_HIPS, handsOnHips) },
  { id: 'handsOnHead', text: 'Put your hands on your head', check: gesture(FACE_AND_WRISTS, handsOnHead) },
  { id: 'turnLeft', text: 'Turn to your left', check: gesture(HEAD_AND_SHOULDERS, turned(1)) },
  { id: 'turnRight', text: 'Turn to your right', check: gesture(HEAD_AND_SHOULDERS, turned(-1)) },
  { id: 'stepBack', text: 'Step back from the camera', check: gesture(HEAD_AND_SHOULDERS, steppedBack) },
];
