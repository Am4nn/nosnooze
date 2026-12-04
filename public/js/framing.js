// The panel shows the whole camera picture, fitted inside it and still. A panel is {W, H} in screen px; the sensor is
// the video's {w, h}; points and boxes are mirrored sensor px, so whatever is drawn in them takes the picture's fit.

const MIN_VISIBILITY = 0.5;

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

// A box the panel's width and the picture's own shape, no taller than the panel, and `top` down so it sits centred in it:
// the picture fills it whole, with nothing cropped and no bands.
export function pictureBox(panel, sensor) {
  const H = Math.min(panel.H, (panel.W * sensor.h) / sensor.w);
  return { W: panel.W, H, top: (panel.H - H) / 2 };
}

// z is screen px per sensor px and (tx, ty) where the picture's top left lands: as large as fits, centred.
export function fitPicture(panel, sensor) {
  const z = Math.min(panel.W / sensor.w, panel.H / sensor.h);
  return { z, tx: (panel.W - sensor.w * z) / 2, ty: (panel.H - sensor.h * z) / 2 };
}
