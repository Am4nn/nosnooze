import { test, after, beforeEach } from 'node:test';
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
const { boxPolygon } = await import('../public/js/logic/room.js');

const BED = { x: 0.1, y: 0.5, w: 0.4, h: 0.3 };
const DOOR = { x: 0.45, y: 0.2, w: 0.1, h: 0.4 };
const shape = (...pairs) => pairs.map(([x, y]) => ({ x, y }));
// The bed in perspective, as traced by hand.
const OUTLINE = shape([0.1, 0.5], [0.4, 0.48], [0.55, 0.7], [0.15, 0.8]);
const door = (points = boxPolygon(DOOR), name = 'Washroom') => ({ points, name });
const map = (over = {}) => ({ bed: OUTLINE, bedDetected: BED, doors: [door()], washroom: 0, moved: false, source: 'auto', checkedAt: null, ...over });
let found;

function routes(findDoors = async (args) => {
  found.push(args);
  return [DOOR];
}) {
  return createRoutes({ current: () => null }, {}, {}, undefined, { system: {}, collectChecks: async () => [], findDoors });
}
const call = (key, body, r = routes()) => r.get(key)({}, body);

beforeEach(() => {
  found = [];
  rmSync(dataDir, { recursive: true, force: true });
  store.write('settings', { ...defaultSettings(), visionModel: 'qwen2.5vl:3b' });
});
after(() => rmSync(dataDir, { recursive: true, force: true }));

test('GET /api/room is an empty map before anything is found', async () => {
  assert.deepEqual(await call('GET /api/room'), { status: 200, json: { bed: null, bedDetected: null, doors: null, washroom: null, moved: false, source: 'auto', checkedAt: null, updatedAt: null } });
});

test('a map saved with boxes and before the detector reference existed reads as outlines with every key', async () => {
  store.write('room', { bed: BED, doors: [DOOR, { x: 0.7, y: 0.2, w: 0.1, h: 0.4 }], washroom: 0, moved: false, source: 'auto', updatedAt: null });
  const { json } = await call('GET /api/room');
  assert.equal(json.bedDetected, null);
  assert.deepEqual(json.bed, boxPolygon(BED));
  assert.deepEqual(json.doors, [{ points: boxPolygon(DOOR), name: 'Other' }, { points: boxPolygon({ x: 0.7, y: 0.2, w: 0.1, h: 0.4 }), name: 'Other' }]);
  assert.equal((await call('PUT /api/room', json)).status, 200);
});

test('a map saved with outlines reads back unchanged', async () => {
  store.write('room', { ...map(), updatedAt: null });
  assert.deepEqual((await call('GET /api/room')).json, { ...map(), updatedAt: null });
});

test('PUT /api/room saves a valid map with its own time stamp and GET returns it', async () => {
  const { status, json } = await call('PUT /api/room', { ...map(), updatedAt: 'whatever' });
  assert.equal(status, 200);
  assert.ok(Date.parse(json.updatedAt) > Date.now() - 5000);
  assert.deepEqual((await call('GET /api/room')).json, json);
  assert.deepEqual({ ...json, updatedAt: null }, { ...map(), updatedAt: null });
});

test('PUT /api/room refuses outlines off the picture, with too few or too many points, crossing or flat', async () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ x: 0.5 + 0.3 * Math.cos(i / 4), y: 0.5 + 0.3 * Math.sin(i / 4) }));
  const bad = [
    map({ bed: BED }),
    map({ bed: shape([0.1, 0.5], [0.4, 0.5]) }),
    map({ bed: many }),
    map({ bed: shape([0.1, 0.5], [1.2, 0.5], [0.4, 0.8]) }),
    map({ bed: shape([0.1, 0.5], [0.5, 0.9], [0.5, 0.5], [0.1, 0.9]) }),
    map({ bed: shape([0.1, 0.5], [0.3, 0.6], [0.5, 0.7]) }),
    map({ bed: [...OUTLINE.slice(0, 3), { x: 0.1, y: 0.8, z: 0 }] }),
    map({ bed: [...OUTLINE.slice(0, 3), [0.1, 0.8]] }),
    map({ doors: [door([0, 2, 1, 3].map((i) => boxPolygon(DOOR)[i]))] }),
  ];
  for (const body of bad) assert.equal((await call('PUT /api/room', body)).status, 400, JSON.stringify(body));
  assert.equal((await call('PUT /api/room', map({ bed: many.slice(0, 24) }))).status, 200);
});

test('PUT /api/room refuses doors without a short name, stray doors and unknown keys', async () => {
  const bad = [
    null,
    [],
    map({ bedDetected: { x: -0.1, y: 0.5, w: 0.4, h: 0.3 } }),
    map({ bedDetected: { x: 0.1, y: 0.5, w: 0, h: 0.3 } }),
    map({ doors: [DOOR] }),
    map({ doors: [{ points: boxPolygon(DOOR) }] }),
    map({ doors: [door(undefined, '')] }),
    map({ doors: [door(undefined, ' Balcony')] }),
    map({ doors: [door(undefined, 'A name that runs long')] }),
    map({ doors: [door(undefined, 7)] }),
    map({ doors: [{ ...door(), kind: 'door' }] }),
    map({ doors: [door(), 'door'] }),
    map({ doors: Array(9).fill(door()), washroom: null }),
    map({ washroom: 1 }),
    map({ washroom: 0.5 }),
    map({ doors: null, washroom: 0 }),
    map({ moved: 'no' }),
    map({ source: 'guess' }),
    { ...map(), extra: 1 },
    { bed: null },
  ];
  for (const body of bad) assert.equal((await call('PUT /api/room', body)).status, 400, JSON.stringify(body));
  assert.equal((await call('PUT /api/room', map({ doors: [door(undefined, 'A name of twenty ch.')] }))).status, 200);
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

test('exits are measured against the current washroom door outline, so moving that door starts them over', async () => {
  await call('PUT /api/room', map());
  await call('POST /api/room/trips', { exit: { x: 0.5, y: 0.4 }, back: { x: 0.5, y: 0.4 } });
  await call('PUT /api/room', map({ bed: boxPolygon(BED) }));
  await call('PUT /api/room', map({ doors: [door(undefined, 'Bathroom')] }));
  assert.equal(store.read('room-stats').trips.length, 1);
  await call('PUT /api/room', map({ doors: [door(boxPolygon({ ...DOOR, x: 0.5 }))] }));
  assert.deepEqual(store.read('room-stats').trips, []);
});

test("a saved room or a new trip brings the last run's room row up to date, and leaves the rest of the run as it was", async () => {
  const last = { at: '2026-12-03T17:02:00.000Z', results: [{ id: 'songs', state: 'pass', detail: '1 song' }, { id: 'room', state: 'fail', detail: 'Washroom door not set' }] };
  store.write('checks-last', last);
  await call('PUT /api/room', map());
  assert.deepEqual(store.read('checks-last'), { ...last, results: [last.results[0], { id: 'room', state: 'pass', detail: 'Bed found, washroom door set' }] });
  for (let i = 0; i < 3; i++) await call('POST /api/room/trips', { exit: { x: 0.9, y: 0.9 }, back: null });
  assert.deepEqual(store.read('checks-last').results[1], { id: 'room', state: 'fail', detail: '3 of your last 3 exits were away from the washroom door' });
});

test('a room saved before any run leaves no run behind', async () => {
  await call('PUT /api/room', map());
  assert.equal(store.read('checks-last', null), null);
});

test('POST /api/routine/skipped notes which step gave way, keeping the last 40', async () => {
  for (let i = 0; i < 41; i++) assert.equal((await call('POST /api/routine/skipped', { step: i % 2 ? 'drink' : 'makeBed' })).status, 200);
  const { skipped } = store.read('skipped-steps');
  assert.equal(skipped.length, 40);
  assert.equal(skipped.at(-1).step, 'makeBed');
  assert.ok(Date.parse(skipped.at(-1).at) > Date.now() - 5000);
  assert.equal((await call('POST /api/routine/skipped', { step: 'squats' })).status, 200);
  for (const body of [{ step: 'prompt' }, { step: 'constructor' }, {}, undefined]) assert.equal((await call('POST /api/routine/skipped', body)).status, 400, JSON.stringify(body));
});

test('the vision check counts only the bed steps that gave way', async () => {
  store.write('skipped-steps', { skipped: [{ step: 'drink', at: '2026-12-01T06:40:00Z' }, { step: 'makeBed', at: '2026-12-02T06:41:00Z' }] });
  assert.deepEqual(liveChecks({ system: {}, ollama: {}, loadSettings: () => null, loadArmed: () => null }).loadSkippedBedChecks(), ['2026-12-02T06:41:00Z']);
});

test('checkedAt is kept with the map and refused unless it is a time stamp or null', async () => {
  const stamp = '2026-12-03T06:30:00.000Z';
  assert.equal((await call('PUT /api/room', map())).status, 200);
  assert.equal((await call('PUT /api/room', map({ checkedAt: stamp }))).json.checkedAt, stamp);
  assert.equal((await call('GET /api/room')).json.checkedAt, stamp);
  for (const checkedAt of ['yesterday', 7, '2026-12-03', undefined]) assert.equal((await call('PUT /api/room', map({ checkedAt }))).status, 400, String(checkedAt));
});

test('checkedAt is cleared when the bed or the washroom door changes, but not for a rename', async () => {
  const stamp = '2026-12-03T06:30:00.000Z';
  const saved = async (over) => (await call('PUT /api/room', map({ checkedAt: stamp, ...over }))).json.checkedAt;
  await call('PUT /api/room', map({ checkedAt: stamp }));
  assert.equal(await saved({ doors: [door(undefined, 'Bathroom')] }), stamp);
  assert.equal(await saved({}), stamp);
  assert.equal(await saved({ bed: shape([0.1, 0.5], [0.4, 0.48], [0.55, 0.7]) }), null);
  assert.equal(await saved({ bed: shape([0.1, 0.5], [0.4, 0.48], [0.55, 0.7]) }), stamp);
  assert.equal(await saved({ doors: [door(boxPolygon({ ...DOOR, y: 0.25 }))] }), null);
});
