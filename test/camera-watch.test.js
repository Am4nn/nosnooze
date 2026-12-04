import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameGap, retryDelay, steadyFor, steadySince } from '../public/js/logic/camera-watch.js';

test('a short gap in the frames is nothing yet, however late the page ran', () => {
  assert.equal(frameGap(4999, 0, 0), null);
  assert.equal(frameGap(4999, 8000, 0), null);
});

test('frames that stop for 5 s while the page runs on time are a silent camera', () => {
  assert.equal(frameGap(5000, 0, 0), 'camera-silent');
  assert.equal(frameGap(9000, 999, 0), 'camera-silent');
});

test('a gap the page was held up in for a second or more is a pause in the page, never a dead camera', () => {
  assert.equal(frameGap(8500, 1000, 0), 'page-pause');
  assert.equal(frameGap(8500, 8250, 0), 'page-pause');
});

test('a track muted for 5 s is a silent camera too, even while frames still come, unless the page was held up', () => {
  assert.equal(frameGap(30, 0, 4999), null);
  assert.equal(frameGap(30, 0, 5000), 'camera-silent');
  assert.equal(frameGap(30, 1200, 5000), 'page-pause');
});

test('a camera is tried again every 10 s, and a model that failed every 30 s', () => {
  for (const reason of ['camera', 'stalled', 'dark']) assert.equal(retryDelay(reason), 10_000, reason);
  assert.equal(retryDelay('model'), 30_000);
});

test('frames arriving without a break for 2 s are steady; a break of more than half a second starts the count again', () => {
  let since = null;
  let last = 0;
  for (let t = 0; t <= 2100; t += 33) {
    since = steadySince(since, last, t);
    last = t;
  }
  assert.equal(since, 0);
  assert.equal(steadyFor(since, last, last), true);
  assert.equal(steadyFor(0, 1980, 1999), false);
  assert.equal(steadySince(since, last, last + 501), last + 501);
  assert.equal(steadySince(since, last, last + 500), 0);
});

test('steady frames that then stop are no longer steady, and no frames at all never are', () => {
  assert.equal(steadyFor(0, 2500, 2900), true);
  assert.equal(steadyFor(0, 2500, 3001), false);
  assert.equal(steadyFor(null, 2500, 2600), false);
});
