import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyBox, chestBox, followCrop, framePoints, frameTarget, placeCrop } from '../public/js/framing.js';
import { body } from './helpers/body.js';

// The C270's full 4:3 sensor.
const SENSOR = { w: 1280, h: 960 };
const PANEL = { W: 1138, H: 928, safe: { x: 60, y: 96, w: 840, h: 780 } };
const COVER = Math.max(1138 / 1280, 928 / 960);
const MAX = 1138 / (0.4 * 1280);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
const placed = (b) => placeCrop(PANEL, SENSOR, frameTarget(PANEL, SENSOR, b));

test('the box is padded 12% above, 6% below and 15% each side of its larger edge before it is fitted', () => {
  const tall = box(500, 100, 700, 600);
  // 200×500 → size 500 → padded 350×590; the safe rect is 840×780, so height decides.
  near(frameTarget(PANEL, SENSOR, tall).z, Math.max(COVER, Math.min(840 / 350, 780 / 590)));
  const target = frameTarget(PANEL, SENSOR, box(400, 300, 520, 360));
  // 120×60 → size 120 → centre y shifts by (6% − 12%) / 2 of the size.
  near(target.cx, 460);
  near(target.cy, 330 + (0.06 - 0.12) * 120 / 2);
});

test('zoom never drops below covering the panel nor crops narrower than 40% of the sensor', () => {
  near(frameTarget(PANEL, SENSOR, box(0, 0, 1280, 960)).z, COVER);
  near(frameTarget(PANEL, SENSOR, box(600, 300, 610, 310)).z, MAX);
});

test('the padded box centre lands on the safe rect centre when the edges allow it', () => {
  const b = box(560, 200, 720, 520);
  const target = frameTarget(PANEL, SENSOR, b);
  const { tx, ty, z } = placeCrop(PANEL, SENSOR, target);
  near(tx + target.cx * z, 60 + 840 / 2);
  near(ty + target.cy * z, 96 + 780 / 2);
});

test('the crop is clamped so the video always covers the panel', () => {
  for (const b of [box(0, 0, 80, 200), box(1200, 760, 1280, 960)]) {
    const { tx, ty, z } = placed(b);
    assert.ok(tx <= 0 && ty <= 0);
    assert.ok(tx + 1280 * z >= PANEL.W - 1e-9 && ty + 960 * z >= PANEL.H - 1e-9);
  }
  near(placed(box(0, 0, 80, 200)).tx, 0);
  near(placed(box(1200, 760, 1280, 960)).ty, PANEL.H - 960 * placed(box(1200, 760, 1280, 960)).z);
});

test('nobody in frame means the whole room, centred on the panel', () => {
  const target = frameTarget(PANEL, SENSOR, null);
  near(target.z, COVER);
  const { tx, ty } = placeCrop(PANEL, SENSOR, target);
  near(tx, (PANEL.W - 1280 * COVER) / 2);
  near(ty, 0);
});

const at = (state, b, nowMs, snap = false) => followCrop(state, { view: PANEL, sensor: SENSOR, box: b, nowMs, snap });
// Small enough that the zoom sits above cover, so widening changes it.
const desk = box(560, 200, 720, 520);

test('the first frame snaps to the target, then each frame eases with a 450 ms time constant', () => {
  let state = at(null, desk, 0);
  const from = state.crop;
  assert.deepEqual(from, frameTarget(PANEL, SENSOR, desk));
  const moved = box(340, 200, 500, 520);
  const to = frameTarget(PANEL, SENSOR, moved);
  state = at(state, moved, 450);
  near(state.crop.cx, from.cx + (to.cx - from.cx) * (1 - Math.exp(-1)));
});

test('reduced motion snaps straight to the target', () => {
  const moved = box(340, 200, 500, 520);
  const state = at(at(null, desk, 0), moved, 16, true);
  assert.deepEqual(state.crop, frameTarget(PANEL, SENSOR, moved));
});

test('a target change under 4% of the panel is ignored', () => {
  const start = at(null, desk, 0);
  const swayed = at(start, box(570, 205, 730, 525), 100);
  assert.deepEqual(swayed.goal, start.goal);
  assert.deepEqual(swayed.crop, start.crop);
  const stepped = at(start, box(660, 200, 820, 520), 100);
  assert.notDeepEqual(stepped.goal, start.goal);
});

test('when they leave the frame the crop holds 1 s, then widens to the whole room', () => {
  let state = at(null, desk, 0);
  const held = state.crop;
  state = at(state, null, 500);
  state = at(state, null, 999);
  assert.deepEqual(state.crop, held);
  const room = frameTarget(PANEL, SENSOR, null);
  for (let t = 1016; t <= 2200; t += 16) state = at(state, null, t);
  assert.deepEqual(state.goal, room);
  // Most of the way out after the 1.2 s ease.
  assert.ok(Math.abs(state.crop.z - room.z) < 0.1 * Math.abs(held.z - room.z));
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

test('the chest box runs from the head down to chest height', () => {
  const points = framePoints(body(), SENSOR);
  const shoulderY = (points[11].y + points[12].y) / 2;
  const hipY = (points[23].y + points[24].y) / 2;
  const b = chestBox(points, SENSOR);
  near(b.y1, shoulderY + 0.47 * (hipY - shoulderY));
  near(b.y0, bodyBox(points, SENSOR).y0);
  assert.ok(b.y1 < bodyBox(points, SENSOR).y1);
});
