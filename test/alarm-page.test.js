import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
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
// A Chrome that fails under load must fail the test, never hang the whole run.
const TEST_TIMEOUT_MS = 90_000;

const said = (lines) => lines.filter((line) => line.event === 'voice').map((line) => line.fields.line);
const resumed = (lines) => lines.filter((line) => line.event === 'resume').map((line) => line.fields);
const PROGRESS = {
  steps: [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }, { type: 'squats', target: 10 }],
  index: 2,
  upAt: new Date().toISOString(),
  tasks: [{ type: 'drink', ms: 9000 }, { type: 'makeBed', ms: 20000 }],
  thoughtUsed: true,
  awaySince: null,
  exitAt: null,
};
const CASES = [
  { name: 'a ringing morning', session: { kind: 'morning' } },
  // A re-check first looks from its window, with the song off and the voice guide quiet.
  {
    name: "a ringing re-check's quick check",
    session: { kind: 'recheck' },
    check: (lines) => {
      assert.ok(lines.some((line) => line.event === 'stage' && line.fields.stage === 'quick'), `no quick check; its lines: ${JSON.stringify(lines)}`);
      assert.deepEqual(said(lines), []);
    },
  },
  // Once full screen a re-check starts on its routine, so the voice guide speaks at once; with no recordings here its
  // lines fall back to the laptop's own voice. That voice would reach the speakers past --mute-audio, so the speech API is
  // off here, which the fallback has to survive too.
  {
    name: 'a re-check gone full screen',
    session: { kind: 'recheck', escalatedAt: new Date().toISOString() },
    check: (lines) => assert.ok(said(lines).includes('recheck'), `the guide never spoke; its lines: ${JSON.stringify(lines)}`),
  },
  // A page opened again carries on from the step the last one reached. Squats are on, as every extra is here, and must not
  // take the place of the steps it was given; until the routine is under way it still tells the server the same progress.
  // The first beat goes out before the settings are in, so these wait for one after.
  {
    name: 'a ringing morning a page had got through two steps of',
    session: { kind: 'morning', progress: PROGRESS },
    beats: 2,
    check: (lines, beat) => {
      assert.deepEqual(resumed(lines), [{ index: 2, steps: 4 }]);
      assert.deepEqual(beat.progress, PROGRESS);
    },
  },
  // A re-check starts its routine as the page opens, so it carries on at once, from the move it was given.
  {
    name: 'a re-check gone full screen that a page had got one move into',
    session: {
      kind: 'recheck',
      escalatedAt: new Date().toISOString(),
      progress: { steps: [{ type: 'prompt', id: 'armsOut' }, { type: 'prompt', id: 'turnLeft' }], index: 1, upAt: null, tasks: [{ type: 'prompt', ms: 4000 }], thoughtUsed: false, awaySince: null, exitAt: null },
    },
    check: (lines) => {
      assert.deepEqual(resumed(lines), [{ index: 1, steps: 2 }]);
      assert.deepEqual(lines.filter((line) => line.event === 'step start').map((line) => line.fields.step), ['turnLeft']);
    },
  },
  // Progress it cannot use is a fresh start, squats and all. The beat before the settings are in keeps no steps, which
  // would lack the squats.
  {
    name: 'a ringing morning with progress it cannot use',
    session: { kind: 'morning', progress: { steps: 'x' } },
    beats: 2,
    check: (lines, beat, firstBeat) => {
      assert.deepEqual(resumed(lines), []);
      assert.equal(firstBeat.progress, null);
      assert.equal(beat.progress.index, 0);
      assert.ok(beat.progress.steps.some((step) => step.type === 'squats'), JSON.stringify(beat.progress.steps));
    },
  },
  // A morning opens before its ring to warm up: the camera at once, the song and the voice guide only from the ring, on the
  // same page. The wait leaves time for Chrome to start under load.
  {
    name: 'a morning warming up before its ring',
    session: { kind: 'morning' },
    ringsInMs: 15_000,
    until: (lines) => lines.some((line) => line.event === 'songs'),
    check: (lines, beat, firstBeat, session, queuedAt) => {
      const ringsAt = Date.parse(session.ringsAt);
      const at = (event) => lines.find((line) => line.event === event)?.at;
      assert.deepEqual(lines.filter((line) => line.event === 'stage').map((line) => line.fields.stage).slice(0, 2), ['countdown', 'ring']);
      assert.ok(at('camera on') < ringsAt, `the camera waited for the ring; its lines: ${JSON.stringify(lines)}`);
      assert.equal(queuedAt.length, 1);
      assert.ok(queuedAt[0] >= ringsAt, `the songs were asked for ${ringsAt - queuedAt[0]} ms before the ring`);
      assert.ok(at('songs') >= ringsAt, `the song came before the ring; its lines: ${JSON.stringify(lines)}`);
      assert.deepEqual(said(lines), []);
    },
  },
];

for (const { name, session: shape, beats: awaited = 1, ringsInMs, until = () => true, check } of CASES) test(`the alarm page opens on ${name} without an error and keeps beating`, { skip: !existsSync(chromePath()) && 'Chrome is not installed', timeout: TEST_TIMEOUT_MS }, async () => {
  const lines = [];
  // When the page asked for the songs, which it does as the song starts.
  const queuedAt = [];
  let beats = 0;
  let firstBeat = null;
  let lastBeat = null;
  const errors = () => lines.filter((line) => line.level === 'error');
  const extras = Object.fromEntries(Object.keys(defaultSettings().extras).map((name) => [name, true]));
  const ok = (json) => async () => ({ status: 200, json });
  const session = { ...shape, phase: 'ringing', startedAt: new Date().toISOString(), ...(ringsInMs && { ringsAt: new Date(Date.now() + ringsInMs).toISOString() }) };
  const routes = new Map([
    ['GET /api/alarm', ok(session)],
    ['GET /api/settings', ok({ ...defaultSettings(), extras, washroomMinutes: 25 })],
    ['GET /api/plan', ok({ plan: 'Make tea' })],
    ['GET /api/voice/level', ok({ level: 0.3 })],
    ['GET /api/music/queue', async () => (queuedAt.push(Date.now()), { status: 200, json: { queue: [] } })],
    ['POST /api/alarm/heartbeat', async (req, body) => (beats++, (firstBeat ??= body), (lastBeat = body), { status: 200, json: session })],
    // Kept with when it arrived, so a case can tell what came before the ring.
    ['POST /api/log', async (req, body) => (lines.push({ ...body, at: Date.now() }), { status: 200, json: {} })],
  ]);
  const server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = mkdtempSync(join(tmpdir(), 'nosnooze-page-'));
  const chrome = spawn(chromePath(), ['--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio', '--disable-speech-api', '--autoplay-policy=no-user-gesture-required', `http://127.0.0.1:${server.address().port}/alarm.html`], { stdio: 'ignore' });
  // Watched from the start: a Chrome that quits early has already exited by the time the test ends.
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  try {
    const startedAt = Date.now();
    while (beats < awaited && errors().length === 0 && Date.now() - startedAt < BOOT_TIMEOUT_MS) await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(errors(), []);
    assert.ok(beats >= awaited, `the page beat ${beats} of ${awaited} times; its lines: ${JSON.stringify(lines)}`);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    while (!until(lines) && errors().length === 0 && Date.now() - startedAt < BOOT_TIMEOUT_MS + (ringsInMs ?? 0)) await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(errors(), []);
    check?.(lines, lastBeat, firstBeat, session, queuedAt);
  } finally {
    // The whole tree of this test's own Chrome, since its helper processes outlive the browser and hold the profile. Under
    // load they can take seconds to let go of it.
    spawnSync('taskkill', ['/F', '/T', '/PID', String(chrome.pid)], { stdio: 'ignore' });
    await exited;
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 30, retryDelay: 200 });
  }
});
