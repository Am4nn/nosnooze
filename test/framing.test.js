import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyBox, fitPicture, framePoints, pictureBox } from '../public/js/framing.js';
import { body } from './helpers/body.js';

// The C270's full 4:3 sensor, and the 16:9 picture most cameras send.
const SENSOR = { w: 1280, h: 960 };
const WIDE = { w: 1280, h: 720 };
const PANEL = { W: 1138, H: 928 };
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('the whole picture fits the panel, as large as it can be, and centred', () => {
  for (const sensor of [SENSOR, WIDE]) {
    const { z, tx, ty } = fitPicture(PANEL, sensor);
    assert.ok(sensor.w * z <= PANEL.W + 1e-9 && sensor.h * z <= PANEL.H + 1e-9);
    assert.ok(Math.abs(sensor.w * z - PANEL.W) < 1e-9 || Math.abs(sensor.h * z - PANEL.H) < 1e-9);
    near(tx * 2 + sensor.w * z, PANEL.W);
    near(ty * 2 + sensor.h * z, PANEL.H);
  }
  // A 16:9 picture on the full 16:9 screen fills it exactly.
  assert.deepEqual(fitPicture({ W: 1920, H: 1080 }, WIDE), { z: 1.5, tx: 0, ty: 0 });
});

test("the split view's camera box takes the picture's shape at the cell's width, centred in the cell, so the picture fills it", () => {
  const wide = pictureBox(PANEL, WIDE);
  near(wide.W, 1138);
  near(wide.H, 640.125);
  near(wide.top, 143.9375);
  const full = pictureBox(PANEL, SENSOR);
  near(full.H, 853.5);
  near(full.top, 37.25);
  for (const sensor of [SENSOR, WIDE]) {
    const fit = fitPicture(pictureBox(PANEL, sensor), sensor);
    near(fit.tx, 0);
    near(fit.ty, 0);
    near(sensor.w * fit.z, 1138);
  }
  // A picture taller than the cell keeps to the cell's height.
  assert.deepEqual(pictureBox(PANEL, { w: 720, h: 1280 }), { W: 1138, H: 928, top: 0 });
});

test('landmarks become mirrored sensor pixels so their right hand shows on the right', () => {
  const pose = body({ 16: { x: 0.42, y: 0.08 } });
  const points = framePoints(pose, SENSOR);
  near(points[16].x, (1 - 0.42) * 1280);
  near(points[16].y, 0.08 * 960);
  assert.equal(points[16].visible, true);
});

test('the body box spans visible landmarks only, clamped to the sensor', () => {
  const points = framePoints(body({ 0: { x: 0.5, y: -0.2 }, 27: { visibility: 0.1, y: 0.99 } }), SENSOR);
  const b = bodyBox(points, SENSOR);
  near(b.y0, 0);
  assert.ok(b.y1 < 0.99 * 960);
  assert.equal(bodyBox(points.map((p) => ({ ...p, visible: false })), SENSOR), null);
});
