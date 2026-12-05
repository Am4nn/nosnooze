import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(done, ms) {
  for (const startedAt = Date.now(); !done() && Date.now() - startedAt < ms; ) await sleep(200);
}
const said = (lines) => lines.filter((line) => line.event === 'voice').map((line) => line.fields.line);
const resumed = (lines) => lines.filter((line) => line.event === 'resume').map((line) => line.fields);
const stages = (lines) => lines.filter((line) => line.event === 'stage').map((line) => line.fields.stage);
const PROGRESS = {
  steps: [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }, { type: 'squats', target: 10 }],
  index: 2,
  letGo: [],
  upAt: new Date().toISOString(),
  tasks: [{ type: 'drink', ms: 9000 }, { type: 'makeBed', ms: 20000 }],
  thoughtUsed: true,
  awaySince: null,
  exitAt: null,
};
// Saved while the routine still had moves to hold.
const MOVES_PROGRESS = {
  ...PROGRESS,
  steps: [{ type: 'prompt', id: 'armsOut' }, { type: 'drink' }, { type: 'prompt', id: 'turnLeft' }, { type: 'makeBed' }],
  index: 1,
  tasks: [{ type: 'prompt', ms: 4000 }],
};
// A bed outlined in a corner that the fake camera's picture leaves empty.
const ROOM = { bed: [{ x: 0.02, y: 0.02 }, { x: 0.2, y: 0.02 }, { x: 0.2, y: 0.2 }, { x: 0.02, y: 0.2 }], bedDetected: null, doors: null, washroom: null, moved: false, source: 'auto', checkedAt: null, updatedAt: null };
const BUTTON_CENTRE = "(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.getElementById('upbtn').getBoundingClientRect())";
const RECORD_LINE = "document.getElementById('recline').textContent";
// The fake camera sends 20 frames a second here; a page held up by the recording would see fewer and run late.
const MIN_FPS = 15;
const MAX_LAG_MS = 250;
const health = (lines) => lines.filter((line) => line.event === 'camera health').map((line) => line.fields);

// The page's own DevTools, to look at it and to press its button as a person would.
async function devtools(profile) {
  const portFile = join(profile, 'DevToolsActivePort');
  await waitFor(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), BOOT_TIMEOUT_MS);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
  const replies = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(data);
    replies.get(reply.id)?.(reply.result);
  };
  const send = (method, params) => new Promise((resolve) => {
    replies.set(++lastId, resolve);
    socket.send(JSON.stringify({ id: lastId, method, params }));
  });
  return {
    evaluate: async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value,
    async click(x, y) {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    },
    close: () => socket.close(),
  };
}

const CASES = [
  { name: 'a ringing morning', session: { kind: 'morning' } },
  // A re-check first looks from its window, with the song off and the voice guide quiet.
  {
    name: "a ringing re-check's quick check",
    session: { kind: 'recheck' },
    check: (lines) => {
      assert.deepEqual(stages(lines), ['quick']);
      assert.deepEqual(said(lines), []);
    },
  },
  // Seen up, here by its bed seen empty, the quick check offers its button, focused, and a click on it passes the
  // re-check. Once the pass is in the voice guide says so; with no recordings here its line falls back to the laptop's own
  // voice. That voice would reach the speakers past --mute-audio, so the speech API is off here, which the fallback has to
  // survive too. The bed counts as empty 10 s after the model has loaded, which can take a while under load.
  {
    name: "a re-check's quick check, passed by its button",
    session: { kind: 'recheck' },
    room: ROOM,
    within: 60_000,
    until: (lines) => lines.some((line) => line.event === 'recheck' && line.fields.up === 'bed empty'),
    act: async (page, lines) => {
      assert.equal(await page.evaluate('document.activeElement.id'), 'upbtn');
      const { x, y } = await page.evaluate(BUTTON_CENTRE);
      await page.click(x, y);
      await waitFor(() => said(lines).includes('done'), BOOT_TIMEOUT_MS);
    },
    check: (lines, beat, firstBeat, session, queuedAt, passes) => {
      assert.deepEqual(passes, [{ startedAt: session.startedAt, upAt: null, tasks: [] }]);
      assert.deepEqual(stages(lines), ['quick', 'done']);
      assert.ok(lines.some((line) => line.event === 'up button'), JSON.stringify(lines));
      assert.deepEqual(said(lines), ['done']);
    },
  },
  // Full screen a re-check rings until they are seen up, which the fake camera never shows, so the guide stays quiet.
  {
    name: 'a re-check gone full screen',
    session: { kind: 'recheck', escalatedAt: new Date().toISOString() },
    check: (lines) => {
      assert.deepEqual(stages(lines), ['escalated']);
      assert.deepEqual(said(lines), []);
    },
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
  // A re-check has no routine, so progress a page once saved for one is left alone, and none is sent.
  {
    name: 'a re-check gone full screen with progress from a routine it no longer has',
    session: {
      kind: 'recheck',
      escalatedAt: new Date().toISOString(),
      progress: MOVES_PROGRESS,
    },
    beats: 2,
    check: (lines, beat) => {
      assert.deepEqual(resumed(lines), []);
      assert.deepEqual(stages(lines), ['escalated']);
      assert.equal(beat.progress, null);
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
  // Progress saved while the routine had moves is a fresh start too, on a routine of tasks alone.
  {
    name: 'a ringing morning with progress saved while the routine had moves',
    session: { kind: 'morning', progress: MOVES_PROGRESS },
    beats: 2,
    check: (lines, beat) => {
      assert.deepEqual(resumed(lines), []);
      assert.equal(beat.progress.index, 0);
      assert.deepEqual(beat.progress.steps.map((step) => step.type).sort(), ['drink', 'makeBed', 'squats', 'washroom']);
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
      assert.deepEqual(stages(lines).slice(0, 2), ['countdown', 'ring']);
      assert.ok(at('camera on') < ringsAt, `the camera waited for the ring; its lines: ${JSON.stringify(lines)}`);
      assert.equal(queuedAt.length, 1);
      assert.ok(queuedAt[0] >= ringsAt, `the songs were asked for ${ringsAt - queuedAt[0]} ms before the ring`);
      assert.ok(at('songs') >= ringsAt, `the song came before the ring; its lines: ${JSON.stringify(lines)}`);
      assert.deepEqual(said(lines), []);
    },
  },
  // Recorded while it rings: the room's outlines, a line a frame and the picture as WebM, said beside the picture, with
  // the camera as fast and the page as free as without. The second health reading has the recording well under way.
  {
    name: 'a ringing morning, recorded',
    session: { kind: 'morning' },
    within: 60_000,
    until: (lines) => health(lines).length >= 2,
    act: async (page) => assert.equal(await page.evaluate(RECORD_LINE), 'Recording · stays on this laptop'),
    check: (lines, beat, firstBeat, session, queuedAt, passes, recorded) => {
      const { fps, lagMs } = health(lines)[1];
      assert.ok(fps >= MIN_FPS && lagMs <= MAX_LAG_MS, JSON.stringify(health(lines)));
      assert.ok(lines.some((line) => line.event === 'recording' && line.fields.video), JSON.stringify(lines));
      // The video's line comes as soon as its first piece is in, the room's with the first frame judged.
      assert.ok(recorded.lines.some((line) => line.video === 0), JSON.stringify(recorded.lines.slice(0, 3)));
      const at = recorded.lines.findIndex((line) => line.room);
      assert.deepEqual(recorded.lines[at].room, { bed: null, door: null });
      const frames = recorded.lines.slice(at + 1).filter((line) => line.stage);
      assert.ok(frames.length > 0 && frames.every((line) => line.stage === 'ring' && line.size.length === 2 && 'state' in line.presence && (line.again || Array.isArray(line.people))));
      assert.deepEqual([...recorded.video[0].subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
    },
  },
  // Switched off, nothing is recorded and nothing on the screen says it is.
  {
    name: 'a ringing morning with recording off',
    session: { kind: 'morning' },
    settings: { recordCamera: false },
    until: (lines) => lines.some((line) => line.event === 'camera on'),
    act: async (page) => assert.equal(await page.evaluate(RECORD_LINE), ''),
    check: (lines, beat, firstBeat, session, queuedAt, passes, recorded) => {
      assert.deepEqual(recorded, { lines: [], video: [], posts: 0 });
      assert.ok(!lines.some((line) => line.event === 'recording'), JSON.stringify(lines));
    },
  },
  // Refused by the server, as when its recordings are deleted while it rings, it records no more and stops saying it does,
  // even once its camera has been opened again.
  {
    name: 'a ringing morning whose recording the server refuses',
    session: { kind: 'morning' },
    refuse: 410,
    within: 60_000,
    until: (lines) => health(lines).length >= 1,
    act: async (page, lines) => {
      assert.equal(await page.evaluate(RECORD_LINE), '');
      await page.evaluate("document.querySelector('video').srcObject.getVideoTracks()[0].stop()");
      await waitFor(() => lines.filter((line) => line.event === 'camera on').length >= 2, 20_000);
      await sleep(SETTLE_MS);
      assert.equal(await page.evaluate(RECORD_LINE), '');
    },
    check: (lines, beat, firstBeat, session, queuedAt, passes, recorded) => {
      assert.equal(lines.filter((line) => line.event === 'camera on').length, 2);
      assert.equal(lines.filter((line) => line.event === 'recording').length, 1);
      assert.equal(recorded.posts, 1);
      assert.deepEqual(lines.filter((line) => line.event === 'recording ended').map((line) => line.fields), [{ why: 410 }]);
    },
  },
  // A camera that drops off the laptop is opened again as soon as the laptop says it is back, not at the next timed try.
  {
    name: 'a ringing morning whose camera drops and comes back',
    session: { kind: 'morning' },
    settings: { recordCamera: false },
    until: (lines) => lines.some((line) => line.event === 'camera on'),
    act: async (page, lines) => {
      await page.evaluate("document.querySelector('video').srcObject.getVideoTracks()[0].stop()");
      await waitFor(() => lines.some((line) => line.event === 'fallback'), 15_000);
      await page.evaluate("navigator.mediaDevices.dispatchEvent(new Event('devicechange'))");
      await waitFor(() => lines.some((line) => line.event === 'camera retry'), 15_000);
    },
    check: (lines) => {
      const dropped = lines.find((line) => line.event === 'fallback');
      const retry = lines.find((line) => line.event === 'camera retry');
      assert.deepEqual(retry.fields, { attempt: 1, ok: true });
      assert.ok(retry.at - dropped.at < 5000, `${retry.at - dropped.at} ms`);
    },
  },
  // A recording that throws as it writes a frame down ends there, and the camera and the models carry on as before.
  {
    name: 'a ringing morning whose recording fails',
    session: { kind: 'morning' },
    until: (lines) => lines.some((line) => line.event === 'recording'),
    act: async (page, lines) => {
      await page.evaluate(`{
        const stringify = JSON.stringify;
        JSON.stringify = (value, ...rest) => {
          if (value && typeof value === 'object' && 'presence' in value && 'size' in value) throw new TypeError('no');
          return stringify(value, ...rest);
        };
      }`);
      await waitFor(() => lines.some((line) => line.event === 'recording failed'), 5000);
      const from = health(lines).length;
      await waitFor(() => health(lines).length > from + 1, 25_000);
      assert.equal(await page.evaluate(RECORD_LINE), '');
    },
    check: (lines) => {
      assert.deepEqual(lines.filter((line) => line.event === 'recording failed').map((line) => line.fields), [{ error: 'TypeError' }]);
      assert.ok(!lines.some((line) => line.event === 'fallback'), JSON.stringify(lines.filter((line) => line.level !== 'info')));
      const { fps, lagMs } = health(lines).at(-1);
      assert.ok(fps >= MIN_FPS && lagMs <= MAX_LAG_MS, JSON.stringify(health(lines)));
    },
  },
];

for (const { name, session: shape, beats: awaited = 1, ringsInMs, room, settings = {}, refuse, within = BOOT_TIMEOUT_MS, until = () => true, act, check } of CASES) test(`the alarm page opens on ${name} without an error and keeps beating`, { skip: !existsSync(chromePath()) && 'Chrome is not installed', timeout: TEST_TIMEOUT_MS }, async () => {
  const lines = [];
  // When the page asked for the songs, which it does as the song starts.
  const queuedAt = [];
  const passes = [];
  const recorded = { lines: [], video: [], posts: 0 };
  let beats = 0;
  let firstBeat = null;
  let lastBeat = null;
  const errors = () => lines.filter((line) => line.level === 'error');
  const extras = Object.fromEntries(Object.keys(defaultSettings().extras).map((name) => [name, true]));
  const ok = (json) => async () => ({ status: 200, json });
  const session = { ...shape, phase: 'ringing', startedAt: new Date().toISOString(), ...(ringsInMs && { ringsAt: new Date(Date.now() + ringsInMs).toISOString() }) };
  const routes = new Map([
    ['GET /api/alarm', ok(session)],
    ['GET /api/settings', ok({ ...defaultSettings(), extras, washroomMinutes: 25, ...settings })],
    ['GET /api/plan', ok({ plan: 'Make tea' })],
    ['GET /api/voice/level', ok({ level: 0.3 })],
    ['GET /api/music/queue', async () => (queuedAt.push(Date.now()), { status: 200, json: { queue: [] } })],
    ['POST /api/alarm/heartbeat', async (req, body) => (beats++, (firstBeat ??= body), (lastBeat = body), { status: 200, json: session })],
    ['POST /api/alarm/pass', async (req, body) => (passes.push(body), { status: 200, json: { ...session, phase: 'passed', passedAt: new Date().toISOString() } })],
    // Kept with when it arrived, so a case can tell what came before the ring.
    ['POST /api/log', async (req, body) => (lines.push({ ...body, at: Date.now() }), { status: 200, json: {} })],
    ['POST /api/recordings/frames', async (req, body) => (recorded.posts++, refuse ? { status: refuse, json: {} } : (recorded.lines.push(...body.lines), { status: 200, json: {} }))],
    ['POST /api/recordings/video', async (req, body) => (recorded.posts++, refuse ? { status: refuse, json: {} } : (recorded.video.push(Buffer.from(body.chunk, 'base64')), { status: 200, json: { part: 0 } }))],
    ...(room ? [['GET /api/room', ok(room)]] : []),
  ]);
  const server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = mkdtempSync(join(tmpdir(), 'nosnooze-page-'));
  const chrome = spawn(chromePath(), ['--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio', '--disable-speech-api', '--autoplay-policy=no-user-gesture-required', `http://127.0.0.1:${server.address().port}/alarm.html`], { stdio: 'ignore' });
  // Watched from the start: a Chrome that quits early has already exited by the time the test ends.
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  try {
    const startedAt = Date.now();
    await waitFor(() => beats >= awaited || errors().length > 0, BOOT_TIMEOUT_MS);
    assert.deepEqual(errors(), []);
    assert.ok(beats >= awaited, `the page beat ${beats} of ${awaited} times; its lines: ${JSON.stringify(lines)}`);
    await sleep(SETTLE_MS);
    await waitFor(() => until(lines) || errors().length > 0, startedAt + within + (ringsInMs ?? 0) - Date.now());
    assert.deepEqual(errors(), []);
    if (act) {
      assert.ok(until(lines), `the page never got there; its lines: ${JSON.stringify(lines)}`);
      const page = await devtools(profile);
      try {
        await act(page, lines);
      } finally {
        page.close();
      }
      assert.deepEqual(errors(), []);
    }
    check?.(lines, lastBeat, firstBeat, session, queuedAt, passes, recorded);
  } finally {
    // The whole tree of this test's own Chrome, since its helper processes outlive the browser and hold the profile. Under
    // load they can take seconds to let go of it.
    spawnSync('taskkill', ['/F', '/T', '/PID', String(chrome.pid)], { stdio: 'ignore' });
    await exited;
    server.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 30, retryDelay: 200 });
  }
});
