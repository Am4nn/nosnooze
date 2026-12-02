import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'nosnooze-open-'));
const { createRoutes } = await import('../server/main.js');

function setup({ session = { phase: 'idle' }, failure = null } = {}) {
  const opened = [];
  const system = {
    openPage: async (path) => {
      if (failure) throw failure;
      opened.push(path);
    },
  };
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system, collectChecks: async () => [] });
  return { open: (body) => routes.get('POST /api/open')({}, body), opened };
}

test('POST /api/open opens Test tonight or Camera setup in the alarm profile', async () => {
  const { open, opened } = setup();
  assert.equal((await open({ page: 'test' })).status, 200);
  assert.equal((await open({ page: 'camera' })).status, 200);
  assert.deepEqual(opened, ['/test.html', '/camera.html']);
});

test('POST /api/open refuses any other page', async () => {
  const { open, opened } = setup();
  for (const body of [{ page: 'alarm' }, { page: 'constructor' }, { page: '../settings' }, {}, undefined]) {
    assert.equal((await open(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(opened, []);
});

test('POST /api/open waits while an alarm owns the camera', async () => {
  const { open, opened } = setup({ session: { phase: 'ringing', kind: 'morning' } });
  assert.equal((await open({ page: 'camera' })).status, 409);
  assert.deepEqual(opened, []);
});

test('POST /api/open reports a Chrome that cannot start as 502', async () => {
  const { open } = setup({ failure: new Error('spawn ENOENT') });
  assert.deepEqual(await open({ page: 'test' }), { status: 502, json: { error: 'spawn ENOENT' } });
});
