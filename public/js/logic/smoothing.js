// A One Euro filter (Casiez, Roussel and Vogel, 2012) on each keypoint's x and y: a low-pass whose cutoff rises with the
// point's speed, so a still body stops trembling and a moving one barely lags. The pose model's shoulders, hips and knees
// move about 0.01 of the picture from frame to frame even on someone lying still, enough to tip a posture sitting on a
// bar. On recorded mornings, without the filter, or with a cutoff of 2 Hz or a speed term of 8, a get-up took 3.4 s to
// read as up instead of 2.0 s; a cutoff or a speed term of 0.5 steadied nothing more and slowed another.
const MIN_CUTOFF_HZ = 1;
// Per unit of the picture a second.
const SPEED_CUTOFF_PER_UNIT_S = 2;
const SPEED_CUTOFF_HZ = 1;

const smoothing = (cutoffHz, dtS) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dtS));

function smoothValue(last, value, dtS) {
  const speed = last.speed + smoothing(SPEED_CUTOFF_HZ, dtS) * ((value - last.value) / dtS - last.speed);
  return { value: last.value + smoothing(MIN_CUTOFF_HZ + SPEED_CUTOFF_PER_UNIT_S * Math.abs(speed), dtS) * (value - last.value), speed };
}

// `filter` is what the last call returned for the same person, or null to start afresh from this pose. Visibility is
// passed through as it is.
export function smoothPose(filter, pose, nowMs) {
  if (!filter) return { pose, filter: { atMs: nowMs, points: pose.map(({ x, y }) => ({ x: { value: x, speed: 0 }, y: { value: y, speed: 0 } })) } };
  const dtS = Math.max(nowMs - filter.atMs, 1) / 1000;
  const points = pose.map(({ x, y }, i) => ({ x: smoothValue(filter.points[i].x, x, dtS), y: smoothValue(filter.points[i].y, y, dtS) }));
  return { pose: pose.map((p, i) => ({ ...p, x: points[i].x.value, y: points[i].y.value })), filter: { atMs: nowMs, points } };
}
