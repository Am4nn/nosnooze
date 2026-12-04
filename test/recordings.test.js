import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-recordings-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');
const { pruneRecordings, recordingSpace } = await import('../server/recordings.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');

const folder = join(dataDir, 'recordings');
const STARTED = '2026-12-05T06:26:00.000Z';
const BASE = '2026-12-05T06-26-00.000Z';
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);
const MORE = Buffer.from([4, 5, 6]);
const DAY = 24 * 3_600_000;
const GB = 1024 ** 3;

let session;
let disk;
let server;
let origin;

before(async () => {
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system: {}, collectChecks: async () => [], recordingSpace: () => disk });
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const recordSwitch = (on) => store.write('settings', { ...defaultSettings(), recordCamera: on });

beforeEach(() => {
  rmSync(folder, { recursive: true, force: true });
  recordSwitch(true);
  session = { kind: 'morning', phase: 'ringing', startedAt: STARTED };
  disk = { free: 50 * GB, used: 0 };
});

const send = (path, body, headers = {}) => fetch(`${origin}${path}`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const frames = (lines, startedAt = STARTED) => send('/api/recordings/frames', { startedAt, lines });
const video = (bytes, part) => send('/api/recordings/video', { startedAt: STARTED, part, chunk: bytes.toString('base64') });
const linesIn = (name) => gunzipSync(readFileSync(join(folder, name))).toString('utf8').trim().split('\n').map((line) => JSON.parse(line));

test('batches of lines are appended to the session\'s gzipped file and read back in order', async () => {
  assert.equal((await frames([{ t: 0, room: { bed: null, door: null } }, { t: 33, stage: 'ring' }])).status, 200);
  assert.equal((await frames([{ t: 66, stage: 'ring' }])).status, 200);
  assert.deepEqual(readdirSync(folder), [`${BASE}.jsonl.gz`]);
  assert.deepEqual(linesIn(`${BASE}.jsonl.gz`).map((line) => line.t), [0, 33, 66]);
});

test('a video starts a numbered file with its header, and later pieces join the file they name', async () => {
  assert.deepEqual(await (await video(WEBM)).json(), { part: 0 });
  assert.equal((await video(MORE, 0)).status, 200);
  // A camera opened again in the same session gets a file of its own.
  assert.deepEqual(await (await video(WEBM)).json(), { part: 1 });
  assert.deepEqual(readFileSync(join(folder, `${BASE}.webm`)), Buffer.concat([WEBM, MORE]));
  assert.deepEqual(readFileSync(join(folder, `${BASE}.1.webm`)), WEBM);
});

test('a video that does not start with a WebM header, a piece for no file and a chunk that is not base64 are refused', async () => {
  assert.equal((await video(MORE)).status, 400);
  assert.equal((await video(MORE, 3)).status, 404);
  assert.equal((await video(MORE, 'x')).status, 404);
  assert.equal((await send('/api/recordings/video', { startedAt: STARTED, chunk: 'not base64!' })).status, 400);
  assert.equal(existsSync(folder), false);
});

test('only the session on now is recorded, only while the switch is on, and only lines with a time', async () => {
  assert.equal((await frames([{ t: 0 }], '2026-12-04T06:26:00.000Z')).status, 409);
  for (const lines of [[], [{ stage: 'ring' }], [null], 'x', Array.from({ length: 2001 }, (_, t) => ({ t }))]) assert.equal((await frames(lines)).status, 400, JSON.stringify(lines).slice(0, 40));
  recordSwitch(false);
  assert.equal((await frames([{ t: 0 }])).status, 403);
  assert.equal((await video(WEBM)).status, 403);
  recordSwitch(true);
  // Passed with no re-check to come, or gone, it is over.
  for (const over of [{ ...session, phase: 'passed' }, null]) {
    session = over;
    assert.equal((await frames([{ t: 0 }])).status, 409);
    assert.equal((await video(WEBM)).status, 409);
  }
  session = { kind: 'morning', phase: 'passed', startedAt: STARTED, recheckDueAt: '2026-12-05T06:56:00.000Z' };
  assert.equal((await frames([{ t: 0 }])).status, 200);
});

test('an alarm just over still takes its video\'s last piece for 30 s, and no other alarm\'s', async () => {
  assert.deepEqual(await (await video(WEBM)).json(), { part: 0 });
  const endedAgo = (ms) => ({ kind: 'recheck', phase: 'passed', startedAt: STARTED, passedAt: new Date(Date.now() - ms).toISOString(), endedAt: new Date(Date.now() - ms).toISOString() });
  session = endedAgo(3000);
  assert.equal((await video(MORE, 0)).status, 200);
  assert.equal((await frames([{ t: 0 }], '2026-12-04T06:26:00.000Z')).status, 409);
  session = endedAgo(40_000);
  assert.equal((await video(MORE, 0)).status, 409);
  assert.deepEqual(readFileSync(join(folder, `${BASE}.webm`)), Buffer.concat([WEBM, MORE]));
});

test('with under 2 GB free on the drive, or 3 GB of recordings, nothing more is written', async () => {
  for (const full of [{ free: 1.9 * GB, used: 0 }, { free: 50 * GB, used: 3.1 * GB }]) {
    disk = full;
    assert.equal((await frames([{ t: 0 }])).status, 507);
    assert.equal((await video(WEBM)).status, 507);
  }
  assert.equal(existsSync(folder), false);
});

test('the space read is the drive\'s free space and what the recordings take', () => {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'a.webm'), WEBM);
  writeFileSync(join(folder, 'b.jsonl.gz'), MORE);
  const { free, used } = recordingSpace();
  assert.ok(free > 0);
  assert.equal(used, WEBM.length + MORE.length);
});

test('the routes keep to the rules every mutating call follows', async () => {
  const foreign = { Origin: 'http://evil.example' };
  assert.equal((await send('/api/recordings/frames', { startedAt: STARTED, lines: [{ t: 0 }] }, foreign)).status, 403);
  assert.equal((await send('/api/recordings/video', { startedAt: STARTED, chunk: WEBM.toString('base64') }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await send('/api/recordings/delete-all', { confirm: true }, foreign)).status, 403);
  assert.equal(existsSync(folder), false);
});

test('no route serves a recording', async () => {
  await video(WEBM);
  for (const path of ['/api/recordings', `/api/recordings/${BASE}.webm`, `/data/recordings/${BASE}.webm`, `/../data/recordings/${BASE}.webm`]) assert.equal((await fetch(`${origin}${path}`)).status, 404, path);
});

test('delete-all takes every recording, and asks for a confirm', async () => {
  await video(WEBM);
  await frames([{ t: 0 }]);
  assert.equal((await send('/api/recordings/delete-all', {})).status, 400);
  assert.equal(existsSync(folder), true);
  session = null;
  const res = await send('/api/recordings/delete-all', { confirm: true });
  assert.deepEqual([res.status, await res.json()], [200, { stopped: false }]);
  assert.equal(existsSync(folder), false);
  assert.equal((await send('/api/recordings/delete-all', { confirm: true })).status, 200);
});

test('deleted while an alarm records, that alarm records nothing more, and is told so', async () => {
  const startedAt = '2026-12-05T07:30:00.000Z';
  session = { kind: 'morning', phase: 'ringing', startedAt };
  assert.deepEqual(await (await send('/api/recordings/video', { startedAt, chunk: WEBM.toString('base64') })).json(), { part: 0 });
  assert.deepEqual(await (await send('/api/recordings/delete-all', { confirm: true })).json(), { stopped: true });
  assert.equal((await frames([{ t: 0 }], startedAt)).status, 410);
  assert.equal((await send('/api/recordings/video', { startedAt, part: 0, chunk: MORE.toString('base64') })).status, 410);
  assert.equal(existsSync(folder), false);
  // Passed, with only its re-check to come, the camera is already off: there was nothing to stop.
  session = { kind: 'morning', phase: 'passed', startedAt: '2026-12-05T07:40:00.000Z', recheckDueAt: '2026-12-05T08:10:00.000Z' };
  assert.deepEqual(await (await send('/api/recordings/delete-all', { confirm: true })).json(), { stopped: false });
});

test('recordings last written more than 14 days ago are pruned, newer ones kept', () => {
  mkdirSync(folder, { recursive: true });
  const now = Date.now();
  const files = { old: 15 * DAY, edge: 13.9 * DAY, new: 0 };
  for (const [name, age] of Object.entries(files)) {
    writeFileSync(join(folder, `${name}.webm`), WEBM);
    utimesSync(join(folder, `${name}.webm`), new Date(now - age), new Date(now - age));
  }
  // One that cannot be removed is skipped, and the rest still go.
  mkdirSync(join(folder, 'a-folder'));
  utimesSync(join(folder, 'a-folder'), new Date(now - files.old), new Date(now - files.old));
  pruneRecordings(now);
  assert.deepEqual(readdirSync(folder).sort(), ['a-folder', 'edge.webm', 'new.webm']);
  rmSync(folder, { recursive: true });
  pruneRecordings(now);
});
