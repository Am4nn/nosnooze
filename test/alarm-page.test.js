import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server/http.js';

// The server logs each request it refuses, and those lines must not land in the laptop's own logs.
const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-page-data-'));
process.env.DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));
import { defaultSettings } from '../server/schedule.js';
import { chromePath } from '../server/system.js';

// The unit tests never run the page itself, so a page that throws while it loads would ring silently with every test
// green. This opens the real alarm page in a headless Chrome with a fake camera and no sound.
const BOOT_TIMEOUT_MS = 30_000;
// Long enough for the camera, the routine and a few heartbeats to start after the page opens.
const SETTLE_MS = 4000;

test('the alarm page opens on a ringing morning without an error and keeps beating', { skip: !existsSync(chromePath()) && 'Chrome is not installed' }, async () => {
  const lines = [];
  let beats = 0;
  const errors = () => lines.filter((line) => line.level === 'error');
  const extras = Object.fromEntries(Object.keys(defaultSettings().extras).map((name) => [name, true]));
  const ok = (json) => async () => ({ status: 200, json });
  const session = { kind: 'morning', phase: 'ringing', startedAt: new Date().toISOString() };
  const routes = new Map([
    ['GET /api/alarm', ok(session)],
    ['GET /api/settings', ok({ ...defaultSettings(), extras })],
    ['GET /api/plan', ok({ plan: 'Make tea' })],
    ['POST /api/alarm/heartbeat', async () => (beats++, { status: 200, json: session })],
    ['POST /api/log', async (req, body) => (lines.push(body), { status: 200, json: {} })],
  ]);
  const server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = mkdtempSync(join(tmpdir(), 'nosnooze-page-'));
  const chrome = spawn(chromePath(), ['--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio', '--autoplay-policy=no-user-gesture-required', `http://127.0.0.1:${server.address().port}/alarm.html`], { stdio: 'ignore' });
  try {
    const startedAt = Date.now();
    while (beats < 1 && errors().length === 0 && Date.now() - startedAt < BOOT_TIMEOUT_MS) await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(errors(), []);
    assert.ok(beats > 0, `the page never beat; its lines: ${JSON.stringify(lines)}`);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    assert.deepEqual(errors(), []);
  } finally {
    chrome.kill();
    await new Promise((resolve) => chrome.once('exit', resolve));
    server.close();
    // Chrome's helper processes can hold the profile for a few seconds after it exits.
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
