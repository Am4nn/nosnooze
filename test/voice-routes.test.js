import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-voice-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');
const store = await import('../server/store.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

let server;
let base;
let routes;

before(async () => {
  routes = createRoutes({ current: () => null }, {}, {}, undefined, { volume: createVolumeKeeper({ system: {}, store }) });
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  mkdirSync(join(dataDir, 'voice'));
  writeFileSync(join(dataDir, 'voice', 'up.mp3'), 'the up line');
  // A file the list does not name is never served, whatever the address.
  writeFileSync(join(dataDir, 'voice', 'x.mp3'), 'not a line');
  writeFileSync(join(dataDir, 'x.mp3'), 'not a line');
});
after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('a line on the list is served from the voice folder as audio', async () => {
  const res = await fetch(`${base}/api/voice/up`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await res.text(), 'the up line');
});

test('a line on the list with no recording yet is a 404', async () => {
  assert.equal((await fetch(`${base}/api/voice/done`)).status, 404);
});

test('anything not on the list is a 404, however it is written', async () => {
  for (const path of ['x', '../x', '..%2Fx', '%2e%2e', '%2e%2e/x', 'up.mp3', 'UP', '', 'constructor', 'toString', '__proto__']) {
    assert.equal((await fetch(`${base}/api/voice/${path}`)).status, 404, path);
  }
  // The same ids reaching the route as they are, whatever the address parser makes of them.
  for (const id of ['../x', '..\\x', '%2e%2e', 'up.mp3', '']) assert.equal((await routes.get('GET /api/voice/:id')({}, undefined, id)).status, 404, id);
});

test('the level is the one kept from before the alarm, muted or not, and null without one', async () => {
  store.remove('volume-restore');
  assert.deepEqual(await (await fetch(`${base}/api/voice/level`)).json(), { level: null });
  store.write('volume-restore', { level: 0.12, muted: true });
  assert.deepEqual(await (await fetch(`${base}/api/voice/level`)).json(), { level: 0.12 });
});
