import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-room-'));
process.env.DATA_DIR = dataDir;
const { createRoutes } = await import('../server/main.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');
const { OllamaUnavailable } = await import('../server/ollama.js');
const { liveChecks } = await import('../server/checks.js');

const BED = { x: 0.1, y: 0.5, w: 0.4, h: 0.3 };
const DOOR = { x: 0.45, y: 0.2, w: 0.1, h: 0.4 };
const map = (over = {}) => ({ bed: BED, bedDetected: BED, doors: [DOOR], washroom: 0, moved: false, source: 'auto', ...over });
let found;

function routes(findDoors = async (args) => {
  found.push(args);
  return [DOOR];
}) {
  return createRoutes({}, {}, {}, undefined, { system: {}, collectChecks: async () => [], findDoors });
}
const call = (key, body, r = routes()) => r.get(key)({}, body);

beforeEach(() => {
  found = [];
  rmSync(dataDir, { recursive: true, force: true });
  store.write('settings', { ...defaultSettings(), visionModel: 'qwen2.5vl:3b' });
});

test('GET /api/room is an empty map before anything is found', async () => {
  assert.deepEqual(await call('GET /api/room'), { status: 200, json: { bed: null, bedDetected: null, doors: null, washroom: null, moved: false, source: 'auto', updatedAt: null } });
});

test('a map saved before the detector reference existed still reads with every key', async () => {
  store.write('room', { bed: BED, doors: [DOOR], washroom: 0, moved: false, source: 'auto', updatedAt: null });
  const { json } = await call('GET /api/room');
  assert.equal(json.bedDetected, null);
  assert.equal((await call('PUT /api/room', json)).status, 200);
});

test('PUT /api/room saves a valid map with its own time stamp and GET returns it', async () => {
  const { status, json } = await call('PUT /api/room', { ...map(), updatedAt: 'whatever' });
  assert.equal(status, 200);
  assert.ok(Date.parse(json.updatedAt) > Date.now() - 5000);
  assert.deepEqual((await call('GET /api/room')).json, json);
  assert.deepEqual({ ...json, updatedAt: null }, { ...map(), updatedAt: null });
});

test('PUT /api/room refuses boxes off the picture, stray doors and unknown keys', async () => {
  const bad = [
    null,
    [],
    map({ bed: { x: 0.8, y: 0.5, w: 0.4, h: 0.3 } }),
    map({ bed: { x: 0.1, y: 0.5, w: 0, h: 0.3 } }),
    map({ bed: { x: 0.1, y: 0.5, w: 0.4, h: 0.3, label: 'bed' } }),
    map({ bedDetected: { x: -0.1, y: 0.5, w: 0.4, h: 0.3 } }),
    map({ doors: [DOOR, 'door'] }),
    map({ doors: Array(9).fill(DOOR), washroom: null }),
    map({ washroom: 1 }),
    map({ washroom: 0.5 }),
    map({ doors: null, washroom: 0 }),
    map({ moved: 'no' }),
    map({ source: 'guess' }),
    { ...map(), extra: 1 },
    { bed: null },
  ];
  for (const body of bad) assert.equal((await call('PUT /api/room', body)).status, 400, JSON.stringify(body));
  assert.equal((await call('PUT /api/room', map({ bed: null, bedDetected: null, doors: null, washroom: null }))).status, 200);
});

test('POST /api/room/doors finds doors in the sent picture and stores nothing', async () => {
  const before = readdirSync(dataDir);
  const { status, json } = await call('POST /api/room/doors', { imageBase64: 'QUJD', width: 960, height: 720 });
  assert.equal(status, 200);
  assert.deepEqual(json, { doors: [DOOR] });
  assert.deepEqual(found, [{ model: 'qwen2.5vl:3b', imageBase64: 'QUJD', width: 960, height: 720 }]);
  assert.deepEqual(readdirSync(dataDir), before);
});

test('POST /api/room/doors says which part is missing: the model setting, Ollama itself, or an answer', async () => {
  const frame = { imageBase64: 'QUJD', width: 960, height: 720 };
  const failing = routes(async () => {
    throw new Error('vision model returned 500');
  });
  assert.equal((await call('POST /api/room/doors', {}, failing)).status, 400);
  assert.equal((await call('POST /api/room/doors', { imageBase64: 'QUJD', width: 960 }, failing)).status, 400);
  assert.equal((await call('POST /api/room/doors', { imageBase64: 'QUJD', width: 960, height: -1 }, failing)).status, 400);
  assert.deepEqual(await call('POST /api/room/doors', frame, failing), { status: 502, json: { error: "The local AI didn't answer" } });
  const missing = routes(async () => {
    throw new OllamaUnavailable('Ollama is not installed');
  });
  assert.deepEqual(await call('POST /api/room/doors', frame, missing), { status: 503, json: { error: 'Ollama is not installed' } });
  store.write('settings', { ...defaultSettings(), visionModel: '' });
  assert.deepEqual(await call('POST /api/room/doors', frame, failing), { status: 503, json: { error: 'Vision model not set up' } });
});

test('POST /api/room/trips keeps the last 20 exit and return spots, numbers only', async () => {
  for (let i = 0; i < 22; i++) assert.equal((await call('POST /api/room/trips', { exit: { x: i / 100, y: 0.5 }, back: null })).status, 200);
  const { trips } = store.read('room-stats');
  assert.equal(trips.length, 20);
  assert.deepEqual(trips[0], { exit: { x: 0.02, y: 0.5 }, back: null });
  for (const body of [{}, { exit: { x: 2, y: 0 }, back: null }, { exit: 'door', back: null }, { exit: null, back: { x: 0.1, y: 0.1, z: 1 } }]) {
    assert.equal((await call('POST /api/room/trips', body)).status, 400, JSON.stringify(body));
  }
});

test('exits are measured against the current washroom door, so changing that door starts them over', async () => {
  await call('PUT /api/room', map());
  await call('POST /api/room/trips', { exit: { x: 0.5, y: 0.4 }, back: { x: 0.5, y: 0.4 } });
  await call('PUT /api/room', map({ bed: { x: 0.12, y: 0.5, w: 0.4, h: 0.3 } }));
  assert.equal(store.read('room-stats').trips.length, 1);
  await call('PUT /api/room', map({ doors: [{ ...DOOR, x: 0.5 }] }));
  assert.deepEqual(store.read('room-stats').trips, []);
});

test('POST /api/routine/skipped notes which step gave way, keeping the last 40', async () => {
  for (let i = 0; i < 41; i++) assert.equal((await call('POST /api/routine/skipped', { step: i % 2 ? 'drink' : 'makeBed' })).status, 200);
  const { skipped } = store.read('skipped-steps');
  assert.equal(skipped.length, 40);
  assert.equal(skipped.at(-1).step, 'makeBed');
  assert.ok(Date.parse(skipped.at(-1).at) > Date.now() - 5000);
  for (const body of [{ step: 'prompt' }, { step: 'constructor' }, {}, undefined]) assert.equal((await call('POST /api/routine/skipped', body)).status, 400, JSON.stringify(body));
});

test('the vision check counts only the bed steps that gave way', async () => {
  store.write('skipped-steps', { skipped: [{ step: 'drink', at: '2026-12-01T06:40:00Z' }, { step: 'makeBed', at: '2026-12-02T06:41:00Z' }] });
  assert.deepEqual(liveChecks({ system: {}, ollama: {}, loadSettings: () => null, loadArmed: () => null }).loadSkippedBedChecks(), ['2026-12-02T06:41:00Z']);
});
