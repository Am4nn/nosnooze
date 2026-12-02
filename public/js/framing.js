// Auto-framing: the panel shows a scaled, translated crop of the camera picture that follows their body.
// A view is {W, H, safe: {x, y, w, h}} in screen px; the sensor is the video's {w, h}; boxes are mirrored sensor px.

const MIN_VISIBILITY = 0.5;
const PAD_TOP = 0.12;
const PAD_BOTTOM = 0.06;
const PAD_SIDE = 0.15;
// The C270's pixels turn mushy in a crop narrower than 40% of the sensor (2.5× its full-width zoom).
const MIN_CROP_SHARE = 0.4;
const EASE_MS = 450;
const DEADZONE = 0.04;
const EMPTY_HOLD_MS = 1000;
// Chest height as a share of the way from the shoulders down to the hips.
const CHEST_DEPTH = 0.47;

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_HIP = 23;
const RIGHT_HIP = 24;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The picture is shown mirrored, so their right hand appears on the screen's right like in a mirror.
export function framePoints(pose, sensor) {
  return pose.map((p) => ({ x: (1 - p.x) * sensor.w, y: p.y * sensor.h, visible: p.visibility > MIN_VISIBILITY }));
}

export function bodyBox(points, sensor) {
  const visible = points.filter((p) => p.visible);
  if (visible.length === 0) return null;
  const xs = visible.map((p) => p.x);
  const ys = visible.map((p) => p.y);
  return {
    x0: clamp(Math.min(...xs), 0, sensor.w),
    y0: clamp(Math.min(...ys), 0, sensor.h),
    x1: clamp(Math.max(...xs), 0, sensor.w),
    y1: clamp(Math.max(...ys), 0, sensor.h),
  };
}

export function chestBox(points, sensor) {
  const torso = [LEFT_SHOULDER, RIGHT_SHOULDER, LEFT_HIP, RIGHT_HIP].map((i) => points[i]);
  if (!torso.every((p) => p.visible)) return bodyBox(points, sensor);
  const shoulderY = (torso[0].y + torso[1].y) / 2;
  const chestY = shoulderY + CHEST_DEPTH * ((torso[2].y + torso[3].y) / 2 - shoulderY);
  return { ...bodyBox(points.filter((p) => p.y <= chestY), sensor), y1: chestY };
}

// z is screen px per sensor px; (cx, cy) is the sensor point placed at screen point (sx, sy).
export function frameTarget(view, sensor, box) {
  const cover = Math.max(view.W / sensor.w, view.H / sensor.h);
  if (!box) return { z: cover, cx: sensor.w / 2, cy: sensor.h / 2, sx: view.W / 2, sy: view.H / 2 };
  const maxZoom = Math.max(cover, view.W / (MIN_CROP_SHARE * sensor.w));
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const size = Math.max(w, h);
  const z = clamp(Math.min(view.safe.w / (w + 2 * PAD_SIDE * size), view.safe.h / (h + (PAD_TOP + PAD_BOTTOM) * size)), cover, maxZoom);
  return {
    z,
    cx: (box.x0 + box.x1) / 2,
    cy: (box.y0 - PAD_TOP * size + box.y1 + PAD_BOTTOM * size) / 2,
    sx: view.safe.x + view.safe.w / 2,
    sy: view.safe.y + view.safe.h / 2,
  };
}

export function placeCrop(view, sensor, crop) {
  const { z } = crop;
  return {
    z,
    tx: clamp(crop.sx - crop.cx * z, view.W - sensor.w * z, 0),
    ty: clamp(crop.sy - crop.cy * z, view.H - sensor.h * z, 0),
  };
}

function beyondDeadzone(view, sensor, from, to) {
  const a = placeCrop(view, sensor, from);
  const b = placeCrop(view, sensor, to);
  return Math.abs(b.z / a.z - 1) > DEADZONE || Math.abs(b.tx - a.tx) > DEADZONE * view.W || Math.abs(b.ty - a.ty) > DEADZONE * view.H;
}

// One frame of following: hold the last crop briefly when they vanish, widen to the room after that,
// ignore small sways, and ease the shown crop toward the goal (or snap when motion is reduced).
export function followCrop(state, { view, sensor, box, nowMs, snap }) {
  const seenMs = box ? nowMs : state?.seenMs ?? null;
  const holding = !box && state?.goal && seenMs !== null && nowMs - seenMs < EMPTY_HOLD_MS;
  const target = holding ? state.goal : frameTarget(view, sensor, box);
  const goal = state?.goal && !beyondDeadzone(view, sensor, state.goal, target) ? state.goal : target;
  if (!state || snap) return { crop: goal, goal, seenMs, lastMs: nowMs };
  const k = 1 - Math.exp(-(nowMs - state.lastMs) / EASE_MS);
  const crop = Object.fromEntries(Object.entries(state.crop).map(([key, v]) => [key, v + (goal[key] - v) * k]));
  return { crop, goal, seenMs, lastMs: nowMs };
}
