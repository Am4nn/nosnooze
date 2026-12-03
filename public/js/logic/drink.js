import { LEFT_SHOULDER, RIGHT_SHOULDER, distance, isVisible, midpoint, toFrameSpace } from './pose.js';

const NOSE = 0;
const LEFT_WRIST = 15;
const RIGHT_WRIST = 16;
const DRINK_LABELS = ['cup', 'bottle', 'wine glass'];
const MIN_SCORE = 0.4;
// Measured from the nose, since the COCO pose model has no mouth; the nose is a small part of this reach above it.
const MAX_CUP_TO_NOSE_PER_SHOULDER_WIDTH = 1.5 / 3;

export function isDrinking(person, objects, aspect = 1) {
  if (!isVisible(person, [NOSE, LEFT_SHOULDER, RIGHT_SHOULDER])) return false;
  const space = toFrameSpace(person, aspect);
  const shoulderLineY = midpoint(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]).y;
  const wristRaised = [LEFT_WRIST, RIGHT_WRIST].some((i) => isVisible(person, [i]) && space[i].y < shoulderLineY);
  if (!wristRaised) return false;

  const maxDistance = MAX_CUP_TO_NOSE_PER_SHOULDER_WIDTH * distance(space[LEFT_SHOULDER], space[RIGHT_SHOULDER]);
  return objects.some((o) => {
    const centre = { x: (o.box.x + o.box.w / 2) * aspect, y: o.box.y + o.box.h / 2 };
    return DRINK_LABELS.includes(o.label) && o.score >= MIN_SCORE && distance(centre, space[NOSE]) <= maxDistance;
  });
}
