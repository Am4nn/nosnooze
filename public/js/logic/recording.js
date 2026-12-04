// The lines a session's recording keeps, one JSON object each, so a replay can run the same logic on the same input:
// - a room line, { t, room: { bed, door } }: the bed and washroom door outlines in force, written when they change;
// - a video line, { t, video }: the numbered video file of this session that starts at t;
// - a frame line per camera frame the page judged: its stage, the frame size, what the models found (each person's 33
//   landmarks as [x, y, visibility] and the detector's score, the bed watcher's poses, the objects) and the presence
//   reading the page used. A frame on which the models had nothing new says `again` in their place.
// t is in ms since the session started. Nothing else is kept: no names, no paths, no picture.
const PLACES = 1000;

const round = (value) => Math.round(value * PLACES) / PLACES;
const outline = (points) => points?.map(({ x, y }) => [round(x), round(y)]) ?? null;
const landmarks = (pose) => pose.map(({ x, y, visibility }) => [round(x), round(y), round(visibility)]);

export const roomLine = (t, { bed, door }) => ({ t, room: { bed: outline(bed), door: outline(door) } });

export function frameLine(t, { stage, size, results, again, presence }) {
  const { state, up, unseenInBed, bedMaybeTaken } = presence;
  const line = { t, stage, size, presence: { state, up, unseenInBed, bedMaybeTaken } };
  if (again) return { ...line, again: true };
  const { poses, scores, bedPoses, objects } = results;
  return {
    ...line,
    people: poses.map((pose, i) => ({ score: scores[i] === null ? null : round(scores[i]), points: landmarks(pose) })),
    bedPeople: bedPoses.map(landmarks),
    objects: objects.map(({ label, score, box }) => ({ label, score: round(score), box: [box.x, box.y, box.w, box.h].map(round) })),
  };
}

// Back to the shapes the logic takes.
export const toPose = (points) => points.map(([x, y, visibility]) => ({ x, y, visibility }));
export const toOutline = (points) => points?.map(([x, y]) => ({ x, y })) ?? null;
export const toObject = ({ label, score, box: [x, y, w, h] }) => ({ label, score, box: { x, y, w, h } });
