import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-log-route-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');
const { logsWritten } = await import('../server/log.js');
const { defaultSettings } = await import('../server/schedule.js');

const routes = createRoutes({ current: () => null }, { rearm: async () => {} }, {}, undefined, { system: {}, collectChecks: async () => [] });
let server;
let port;

before(async () => {
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

beforeEach(() => rmSync(join(dataDir, 'logs'), { recursive: true, force: true }));

function request(method, path, { headers = {}, body } = {}) {
  const sent = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json', ...headers };
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== undefined)) }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const sendLine = (line, headers) => request('POST', '/api/log', { headers, body: JSON.stringify(line) });

const pad = (n) => String(n).padStart(2, '0');
const today = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

async function written() {
  await logsWritten();
  try {
    return readFileSync(join(dataDir, 'logs', `${today()}.log`), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}
const withoutTimes = ({ at, ms, ...rest }) => rest;

test("a page's line is written under its page with its fields", async () => {
  const presence = { state: 'standing', up: true, bedMaybeTaken: false, legsHidden: false, blockedBy: null };
  assert.equal(await sendLine({ level: 'info', area: 'alarm', event: 'presence', fields: presence }), 200);
  assert.equal(await sendLine({ level: 'error', area: 'app', event: 'error' }), 200);
  assert.deepEqual((await written()).map(withoutTimes), [
    { level: 'info', area: 'alarm', event: 'presence', ...presence },
    { level: 'error', area: 'app', event: 'error' },
  ]);
});

test('the log route is guarded like every change: same host and origin, JSON only', async () => {
  const line = { level: 'info', area: 'alarm', event: 'stage' };
  assert.equal(await sendLine(line, { Origin: 'http://evil.test' }), 403);
  assert.equal(await sendLine(line, { Origin: undefined }), 403);
  assert.equal(await sendLine(line, { Host: 'attacker.test:4748' }), 403);
  assert.equal(await sendLine(line, { 'Content-Type': 'text/plain' }), 415);
  assert.ok((await written()).every((entry) => entry.area === 'api'));
});

test('a line over 2 KB is refused', async () => {
  assert.equal(await sendLine({ level: 'warn', area: 'test', event: 'check', fields: { detail: 'x'.repeat(2100) } }), 413);
  assert.ok(!(await written()).some((entry) => entry.area === 'test'));
});

test('only a known level and page, a short event and flat fields are accepted', async () => {
  const bad = [
    undefined,
    { level: 'debug', area: 'alarm', event: 'stage' },
    { level: 'info', area: 'server', event: 'start' },
    { level: 'info', area: 'alarm', event: '' },
    { level: 'info', area: 'alarm', event: 'e'.repeat(41) },
    { level: 'info', area: 'alarm', event: 'stage', fields: ['ring'] },
    { level: 'info', area: 'alarm', event: 'stage', fields: { stage: { name: 'ring' } } },
    { level: 'info', area: 'alarm', event: 'stage', fields: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`f${i}`, i])) },
  ];
  for (const body of bad) assert.equal(await sendLine(body), 400, JSON.stringify(body)?.slice(0, 60));
  assert.ok(!(await written()).some((entry) => entry.area === 'alarm'));
});

test('a page may send 240 lines a minute; past that its lines are dropped, noted once, and other pages still log', async () => {
  const logRoute = routes.get('POST /api/log');
  for (let i = 0; i < 240; i++) assert.equal((await logRoute({}, { level: 'info', area: 'camera', event: 'step start', fields: { i } })).status, 200);
  assert.equal(await sendLine({ level: 'info', area: 'camera', event: 'step start' }), 429);
  assert.equal(await sendLine({ level: 'info', area: 'camera', event: 'step start' }), 429);
  assert.equal(await sendLine({ level: 'info', area: 'test', event: 'check start' }), 200);
  const lines = await written();
  assert.equal(lines.filter((entry) => entry.event === 'step start').length, 240);
  assert.deepEqual(lines.filter((entry) => entry.event === 'lines dropped').map(withoutTimes), [{ level: 'warn', area: 'camera', event: 'lines dropped', limit: 240 }]);
  assert.ok(!lines.some((entry) => entry.status === 429));
});

test('a refused request is logged by its route, status and time, never by the song name in its address', async () => {
  assert.equal(await request('GET', '/api/song/Secret%20Song.mp3'), 404);
  const [line] = await written();
  assert.deepEqual(withoutTimes(line), { level: 'warn', area: 'api', event: 'request', route: 'GET /api/song/:id', status: 404, error: 'no such song' });
  assert.ok(Number.isInteger(line.ms));
});

test('saved settings log which keys changed, never the name itself', async () => {
  const settings = { ...defaultSettings(), reminderTime: '22:45', name: 'Zelda Quartz' };
  assert.equal(await request('PUT', '/api/settings', { body: JSON.stringify(settings) }), 200);
  const lines = await written();
  assert.deepEqual(lines.map(withoutTimes), [{ level: 'info', area: 'settings', event: 'saved', changed: ['reminderTime', 'name'] }]);
  assert.ok(!JSON.stringify(lines).includes('Zelda'));
});
