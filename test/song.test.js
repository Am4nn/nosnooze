import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');

const songs = join(dataDir, 'songs');
let server;
let base;

before(async () => {
  const alarm = { current: () => null };
  server = createServer({ routes: createRoutes(alarm, {}, {}) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => rmSync(songs, { recursive: true, force: true }));

const song = async (path = '/api/song') => {
  const res = await fetch(base + path);
  return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
};

test('no songs folder, or one without mp3 files, is a 404', async () => {
  assert.equal((await song()).status, 404);
  mkdirSync(join(songs, 'nested.mp3'), { recursive: true });
  writeFileSync(join(songs, 'notes.txt'), 'not a song');
  assert.equal((await song()).status, 404);
});

test('an mp3 in the folder is streamed as audio', async () => {
  mkdirSync(songs);
  writeFileSync(join(songs, 'Morning.MP3'), 'ID3 morning');
  const res = await song();
  assert.equal(res.status, 200);
  assert.equal(res.type, 'audio/mpeg');
  assert.equal(res.text, 'ID3 morning');
});

test('each request picks at random among the mp3 files', async () => {
  mkdirSync(songs);
  writeFileSync(join(songs, 'a.mp3'), 'song a');
  writeFileSync(join(songs, 'b.mp3'), 'song b');
  const heard = new Set();
  for (let i = 0; i < 40 && heard.size < 2; i++) heard.add((await song()).text);
  assert.deepEqual([...heard].sort(), ['song a', 'song b']);
});

test('nothing outside the songs folder is ever served', async (t) => {
  mkdirSync(songs);
  writeFileSync(join(dataDir, 'outside.mp3'), 'outside');
  writeFileSync(join(songs, 'inside.mp3'), 'inside');
  try {
    symlinkSync(join(dataDir, 'outside.mp3'), join(songs, 'link.mp3'));
  } catch {
    t.diagnostic('symlinks need extra rights here; checked without one');
  }
  for (let i = 0; i < 20; i++) assert.equal((await song(`/api/song?file=..%2Foutside.mp3&i=${i}`)).text, 'inside');
});
