// Reading a YOLO pose model exported to ONNX. Its input is one picture of the size it was exported at, with the frame scaled
// to fit and centred; its output holds one column per candidate, channel first: box centre and size, person score, then 17
// COCO keypoints as x, y and score, all in the input's pixels.
// A 16:9 frame fits at half size with thin bands, where a 640 square would add wide ones: on the laptop's integrated GPU
// the square ran at 13 frames a second and this at 19, with the same people found in the room photos.
export const INPUT = { width: 640, height: 384 };
const KEYPOINTS = 17;
const CHANNELS = 5 + 3 * KEYPOINTS;
// Measured on photos of the room: an empty chair or a rumpled bed scored at most 0.32, and someone standing behind the
// chair at least 0.76. At this bar none of 7 empty-chair and 6 empty-bed photos had a body, and all 5 behind the chair did.
const MIN_PERSON_SCORE = 0.5;
// Boxes sharing more than this are one person found twice.
const SAME_PERSON_IOU = 0.7;
// COCO's keypoints in MediaPipe's 33-landmark order. MediaPipe's other slots (inner and outer eyes, mouth, hands, heels
// and toes) have no keypoint here and are never visible.
const MEDIAPIPE_SLOTS = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const LANDMARKS = 33;

export function letterbox(width, height) {
  const scale = Math.min(INPUT.width / width, INPUT.height / height);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  return { scale, x: Math.floor((INPUT.width - w) / 2), y: Math.floor((INPUT.height - h) / 2), w, h };
}

// Candidates scoring at least minScore, with box and keypoints normalized to the frame.
export function readPeople(output, { width, height }, minScore) {
  const count = output.length / CHANNELS;
  const place = letterbox(width, height);
  const x = (value) => (value - place.x) / place.scale / width;
  const y = (value) => (value - place.y) / place.scale / height;
  const people = [];
  for (let i = 0; i < count; i++) {
    const at = (channel) => output[channel * count + i];
    if (at(4) < minScore) continue;
    const [cx, cy, w, h] = [at(0), at(1), at(2) / 2, at(3) / 2];
    people.push({
      score: at(4),
      box: { x0: x(cx - w), y0: y(cy - h), x1: x(cx + w), y1: y(cy + h) },
      keypoints: Array.from({ length: KEYPOINTS }, (_, k) => ({ x: x(at(5 + 3 * k)), y: y(at(6 + 3 * k)), score: at(7 + 3 * k) })),
    });
  }
  return people;
}

function iou(a, b) {
  const overlap = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
  return overlap / (area(a) + area(b) - overlap);
}

// Best first, each kept only if it is not one already kept found again.
export function keepDistinct(people, maxIou) {
  const kept = [];
  for (const p of [...people].sort((a, b) => b.score - a.score)) if (kept.every((k) => iou(k.box, p.box) <= maxIou)) kept.push(p);
  return kept;
}

export function toLandmarks(keypoints) {
  const landmarks = Array.from({ length: LANDMARKS }, () => ({ x: 0, y: 0, visibility: 0 }));
  keypoints.forEach(({ x, y, score }, k) => (landmarks[MEDIAPIPE_SLOTS[k]] = { x, y, visibility: score }));
  return landmarks;
}

export const peopleFrom = (output, frame, maxPoses) =>
  keepDistinct(readPeople(output, frame, MIN_PERSON_SCORE), SAME_PERSON_IOU).slice(0, maxPoses).map((p) => ({ landmarks: toLandmarks(p.keypoints), score: p.score }));
