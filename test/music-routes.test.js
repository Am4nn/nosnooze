import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');

const songs = join(dataDir, 'songs');
let session;
let server;
let base;

before(async () => {
  server = createServer({ routes: createRoutes({ current: () => session }, {}, {}) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  session = null;
  rmSync(songs, { recursive: true, force: true });
  rmSync(join(dataDir, 'music.json'), { force: true });
  mkdirSync(songs);
  for (const name of ['b.mp3', 'a.mp3', 'c.m4a']) writeFileSync(join(songs, name), `song ${name}`);
});

const answer = async (res) => ({ status: res.status, json: await res.json() });
const get = async (path) => answer(await fetch(base + path));
const send = async (method, path, body, headers = { 'Content-Type': 'application/json', Origin: base }) => answer(await fetch(base + path, { method, headers, body: JSON.stringify(body) }));

test('the music page gets the songs, its settings, up next and where the last alarm stopped', async () => {
  assert.deepEqual(await get('/api/music'), {
    status: 200,
    json: {
      settings: { mode: 'order', order: ['a.mp3', 'b.mp3', 'c.m4a'], pinned: [], start: 'continue', nextOnce: null },
      songs: [{ name: 'a.mp3' }, { name: 'b.mp3' }, { name: 'c.m4a' }],
      upNext: ['a.mp3', 'b.mp3', 'c.m4a'],
      last: null,
    },
  });
});

test('a shuffle is drawn once: the page shows it, read after read, and the alarm gets the same', async () => {
  const { json } = await send('PUT', '/api/music', { mode: 'shuffle' });
  assert.equal(json.settings.mode, 'shuffle');
  for (let i = 0; i < 5; i++) assert.deepEqual((await get('/api/music')).json.upNext, json.upNext);
  assert.deepEqual(await get('/api/music/queue'), { status: 200, json: { queue: json.upNext } });
});

test('changes come only from the app itself, and a bad one is refused with the reason', async () => {
  assert.equal((await send('PUT', '/api/music', { mode: 'shuffle' }, { 'Content-Type': 'application/json' })).status, 403);
  assert.deepEqual(await send('PUT', '/api/music', { start: 'middle' }), { status: 400, json: { error: 'start must be one of continue, top' } });
  assert.equal((await get('/api/music')).json.settings.start, 'continue');
});

test('skip and play next take a song in the folder', async () => {
  assert.deepEqual((await send('POST', '/api/music/skip', { name: 'a.mp3' })).json.upNext, ['b.mp3', 'c.m4a', 'a.mp3']);
  const picked = await send('POST', '/api/music/play-next', { name: 'c.m4a' });
  assert.equal(picked.json.settings.nextOnce, 'c.m4a');
  assert.deepEqual(picked.json.upNext, ['c.m4a', 'b.mp3', 'a.mp3']);
  for (const path of ['/api/music/skip', '/api/music/play-next']) {
    assert.deepEqual(await send('POST', path, { name: 'gone.mp3' }), { status: 404, json: { error: 'no such song' } });
  }
});

test('the ringing alarm moves the place; a rehearsal or an alarm that is over leaves it', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  const startedAt = session.startedAt;
  assert.deepEqual(await send('POST', '/api/music/played', { song: 'a.mp3', atSec: 0, startedAt }), { status: 200, json: {} });
  assert.equal((await send('POST', '/api/music/played', { song: 'a.mp3', atSec: 102, startedAt })).status, 200);
  assert.equal((await send('POST', '/api/music/played', { song: 'a.mp3', atSec: -1, startedAt })).status, 400);
  assert.equal((await send('POST', '/api/music/played', { song: 'b.mp3', atSec: 5, startedAt: '2026-12-02T06:30:00.000Z' })).status, 409);
  session = { kind: 'rehearsal', phase: 'ringing', startedAt: '2026-12-03T21:00:00.000Z' };
  assert.deepEqual(await send('POST', '/api/music/played', { song: 'b.mp3', atSec: 5, startedAt: session.startedAt }), { status: 409, json: { error: 'A rehearsal keeps no records' } });
  const { json } = await get('/api/music');
  assert.deepEqual(json.last, { song: 'a.mp3', atSec: 102 });
  assert.deepEqual(json.upNext, ['b.mp3', 'c.m4a', 'a.mp3']);
});

test('one song is streamed by name, and only a file in the songs folder', async () => {
  writeFileSync(join(songs, 'Wake up & go.ogg'), 'ogg song');
  writeFileSync(join(dataDir, 'outside.mp3'), 'outside');
  mkdirSync(join(songs, 'folder.mp3'));
  const m4a = await fetch(`${base}/api/song/c.m4a`);
  assert.equal(m4a.headers.get('content-type'), 'audio/mp4');
  assert.equal(await m4a.text(), 'song c.m4a');
  const ogg = await fetch(`${base}/api/song/${encodeURIComponent('Wake up & go.ogg')}`);
  assert.equal(ogg.headers.get('content-type'), 'audio/ogg');
  assert.equal(await ogg.text(), 'ogg song');
  for (const name of ['..%2Foutside.mp3', 'gone.mp3', 'folder.mp3', '%E0%A4%A']) assert.equal((await fetch(`${base}/api/song/${name}`)).status, 404, name);
});

test('while an alarm is on, reads leave the file alone, and the queue goes on after the last song it played', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  await send('POST', '/api/music/played', { song: 'a.mp3', atSec: 0, startedAt: session.startedAt });
  const file = join(dataDir, 'music.json');
  const kept = readFileSync(file, 'utf8');
  assert.deepEqual((await get('/api/music/queue')).json.queue, ['b.mp3', 'c.m4a', 'a.mp3']);
  assert.deepEqual((await get('/api/music')).json.upNext, ['b.mp3', 'c.m4a', 'a.mp3']);
  assert.equal(readFileSync(file, 'utf8'), kept);
  session = { ...session, phase: 'stopped' };
  await get('/api/music');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).heard, []);
});

test('a music file that cannot be written still gives the page and the alarm their songs', async () => {
  const blocker = join(dataDir, 'music.json.tmp');
  mkdirSync(blocker);
  try {
    assert.deepEqual((await get('/api/music')).json.upNext, ['a.mp3', 'b.mp3', 'c.m4a']);
    assert.deepEqual(await get('/api/music/queue'), { status: 200, json: { queue: ['a.mp3', 'b.mp3', 'c.m4a'] } });
  } finally {
    rmSync(blocker, { recursive: true, force: true });
  }
});
