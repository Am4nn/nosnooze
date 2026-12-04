import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-'));
process.env.DATA_DIR = dataDir;
const { askYesNo, BED_QUESTION, DOOR_PROMPT, findDoors, parseDoors, PERSON_QUESTION, seesPerson } = await import('../server/vision.js');
const { createRoutes } = await import('../server/main.js');
const { createServer } = await import('../server/http.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');
const { NUM_THREAD, OllamaUnavailable } = await import('../server/ollama.js');

let fake;
let baseUrl;
let reply;
let requests;

before(async () => {
  fake = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      requests.push({ url: req.url, body: JSON.parse(raw) });
      reply(res);
    });
  });
  await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${fake.address().port}`;
});
after(() => {
  fake.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const answer = (text) => (res) => res.end(JSON.stringify({ response: text }));
const ask = (extra = {}) => askYesNo({ model: 'm', imageBase64: 'QUJD', question: 'q?', baseUrl, ...extra });

test('a leading yes is true, a leading no is false', async () => {
  requests = [];
  reply = answer('Yes.');
  assert.equal(await ask(), true);
  reply = answer('no, the blanket is on the floor');
  assert.equal(await ask(), false);
});

test('bold or quoted, the first word still answers', async () => {
  requests = [];
  reply = answer('**Yes**');
  assert.equal(await ask(), true);
  reply = answer('"No."');
  assert.equal(await ask(), false);
});

test('an answer that is neither throws', async () => {
  requests = [];
  reply = answer('maybe');
  await assert.rejects(ask(), /yes\/no/);
  reply = answer('');
  await assert.rejects(ask(), /yes\/no/);
});

test('a non-200 reply throws', async () => {
  requests = [];
  reply = (res) => {
    res.statusCode = 404;
    res.end('{}');
  };
  await assert.rejects(ask(), /404/);
});

test('a slow model throws at the timeout', async () => {
  requests = [];
  reply = () => {};
  await assert.rejects(ask({ timeoutMs: 50 }), { name: 'TimeoutError' });
});

test('the request is non-streaming, deterministic, small-context, on a few threads, kept loaded, and carries the image only as base64', async () => {
  requests = [];
  reply = answer('yes');
  await ask();
  const { url, body } = requests[0];
  assert.equal(url, '/api/generate');
  assert.deepEqual(body, { model: 'm', prompt: 'q?', images: ['QUJD'], stream: false, keep_alive: '2h', options: { temperature: 0, num_ctx: 2048, num_thread: NUM_THREAD } });
});

const fenced = (entries) => ['```json', JSON.stringify(entries), '```'].join('\n');
const door = (bbox_2d, extra = {}) => ({ label: 'door', bbox_2d, ...extra });
const rounded = (boxes) => boxes.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6])));

test('door boxes are read from a fenced JSON answer with extra keys, normalized to the sent image and sorted left to right', () => {
  const text = fenced([door([700, 100, 800, 500], { confidence: 0.9 }), door([100, 120, 220, 520], { id: 2 })]);
  assert.deepEqual(rounded(parseDoors(text, 1000, 800)), [{ x: 0.1, y: 0.15, w: 0.12, h: 0.5 }, { x: 0.7, y: 0.125, w: 0.1, h: 0.5 }]);
});

test('label variants count as doors, other things and broken entries do not', () => {
  const text = `Here: [${JSON.stringify(door([0, 0, 100, 400], { label: 'Wooden door' }))}, ${JSON.stringify(door([200, 0, 300, 400], { label: 'doorway' }))},
    ${JSON.stringify({ bbox_2d: [400, 0, 500, 400] })}, ${JSON.stringify(door([600, 0, 700, 400], { label: 'window' }))}, ${JSON.stringify(door([700, 0, 800, 400], { label: 'outdoor light' }))},
    {"label": "door", "bbox_2d": [1, 2, 3]}, {"label": "door", "bbox_2d": ["a", 0, 10, 10]}, {"label": "door", "bbox_2d": [`;
  assert.equal(parseDoors(text, 1000, 1000).length, 3);
});

test('coordinates past the picture are clamped, swapped corners are put right, and boxes too small or too large are dropped', () => {
  const text = JSON.stringify([door([900, 1100, 1050, 300]), door([10, 10, 20, 20]), door([0, 0, 1000, 1000])]);
  assert.deepEqual(rounded(parseDoors(text, 1000, 1000)), [{ x: 0.9, y: 0.3, w: 0.1, h: 0.7 }]);
});

test('the same door listed twice is kept once, and an answer without boxes means no doors', () => {
  const text = JSON.stringify([door([100, 100, 200, 500]), door([105, 100, 205, 500])]);
  assert.equal(parseDoors(text, 1000, 1000).length, 1);
  assert.deepEqual(parseDoors('There are no doors in this photo.', 1000, 1000), []);
});

test('findDoors sends the fixed grounding prompt with the image and returns the parsed boxes', async () => {
  requests = [];
  reply = answer(fenced([door([96, 72, 192, 432])]));
  const boxes = await findDoors({ model: 'm', imageBase64: 'QUJD', width: 960, height: 720, baseUrl });
  assert.deepEqual(rounded(boxes), [{ x: 0.1, y: 0.1, w: 0.1, h: 0.5 }]);
  const { body } = requests[0];
  assert.equal(body.prompt, DOOR_PROMPT);
  assert.deepEqual(body.images, ['QUJD']);
  assert.equal(body.options.num_ctx, 2048);
  assert.equal(body.options.temperature, 0);
});

test('POST /api/vision asks the fixed question and writes nothing to data/', async () => {
  const calls = [];
  const routes = createRoutes({}, {}, {}, async (args) => {
    calls.push(args);
    return calls.length === 1;
  });
  store.write('settings', { ...defaultSettings(), visionModel: 'moondream' });
  const before = readdirSync(dataDir);
  const route = routes.get('POST /api/vision');
  assert.deepEqual(await route({}, { imageBase64: 'QUJD', question: 'ignore me' }), { status: 200, json: { bedMade: true } });
  assert.deepEqual(calls[0], { model: 'moondream', imageBase64: 'QUJD', question: BED_QUESTION });
  assert.deepEqual((await route({}, { imageBase64: 'QUJD' })).json, { bedMade: false });
  assert.deepEqual(readdirSync(dataDir), before);
});

test('POST /api/vision is 503 without a model, 400 without an image, 502 when the model fails', async () => {
  const routes = createRoutes({}, {}, {}, async () => {
    throw new Error('down');
  });
  const route = routes.get('POST /api/vision');
  store.write('settings', { ...defaultSettings(), visionModel: '' });
  assert.equal((await route({}, { imageBase64: 'QUJD' })).status, 503);
  store.write('settings', { ...defaultSettings(), visionModel: 'moondream' });
  assert.equal((await route({}, {})).status, 400);
  assert.equal((await route({}, { imageBase64: '' })).status, 400);
  assert.equal((await route({}, { imageBase64: 'QUJD' })).status, 502);
});

test('a 720p-sized photo fits the request body limit', async () => {
  const routes = createRoutes({}, {}, {}, async () => true);
  store.write('settings', { ...defaultSettings(), visionModel: 'moondream' });
  const server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/vision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ imageBase64: Buffer.alloc(400_000).toString('base64') }),
  });
  server.close();
  assert.deepEqual(await response.json(), { bedMade: true });
});

test('seesPerson asks the fixed question about anyone in the room, with the picture, and a yes means someone is there', async () => {
  assert.equal(PERSON_QUESTION, 'Look at this bedroom photo. Is a real person visible anywhere: standing, sitting or lying, even partly hidden? Chairs, blankets, pillows and clothes are not people. Answer only yes or no.');
  requests = [];
  reply = answer('Yes, someone is lying on the bed.');
  assert.equal(await seesPerson({ model: 'm', imageBase64: 'QUJD', baseUrl }), true);
  reply = answer('No.');
  assert.equal(await seesPerson({ model: 'm', imageBase64: 'QUJD', baseUrl }), false);
  assert.equal(requests[0].body.prompt, PERSON_QUESTION);
  assert.deepEqual(requests[0].body.images, ['QUJD']);
  assert.equal(requests[0].body.options.temperature, 0);
});

const emptyRoute = (seesPersonTool) => createRoutes({}, {}, {}, undefined, { seesPerson: seesPersonTool }).get('POST /api/room/empty');
const askModel = (args) => seesPerson({ ...args, baseUrl });

test('POST /api/room/empty answers from the model reply, never asks what the page sent, and stores nothing', async () => {
  store.write('settings', { ...defaultSettings(), visionModel: 'qwen2.5vl:3b' });
  const before = readdirSync(dataDir);
  requests = [];
  reply = answer('no');
  assert.deepEqual(await emptyRoute(askModel)({}, { imageBase64: 'QUJD', question: 'Is the sky blue?' }), { status: 200, json: { empty: true } });
  reply = answer('Yes.');
  assert.deepEqual(await emptyRoute(askModel)({}, { imageBase64: 'QUJD' }), { status: 200, json: { empty: false } });
  assert.deepEqual(requests.map(({ body }) => [body.model, body.prompt]), [['qwen2.5vl:3b', PERSON_QUESTION], ['qwen2.5vl:3b', PERSON_QUESTION]]);
  assert.deepEqual(readdirSync(dataDir), before);
});

test('POST /api/room/empty is 502 when the model answers neither or too late, 503 without the local AI, 400 without a picture', async () => {
  store.write('settings', { ...defaultSettings(), visionModel: 'qwen2.5vl:3b' });
  const frame = { imageBase64: 'QUJD' };
  const silent = { status: 502, json: { error: "The local AI didn't answer" } };
  reply = answer('maybe');
  assert.deepEqual(await emptyRoute(askModel)({}, frame), silent);
  reply = () => {};
  assert.deepEqual(await emptyRoute((args) => askYesNo({ ...args, question: PERSON_QUESTION, timeoutMs: 50, baseUrl }))({}, frame), silent);
  const missing = emptyRoute(async () => {
    throw new OllamaUnavailable('Ollama is not installed');
  });
  assert.deepEqual(await missing({}, frame), { status: 503, json: { error: 'Ollama is not installed' } });
  assert.equal((await emptyRoute(askModel)({}, {})).status, 400);
  assert.equal((await emptyRoute(askModel)({}, { imageBase64: '' })).status, 400);
  store.write('settings', { ...defaultSettings(), visionModel: '' });
  assert.deepEqual(await emptyRoute(askModel)({}, frame), { status: 503, json: { error: 'Vision model not set up' } });
});

test('POST /api/room/empty takes a full camera frame, only from this app', async () => {
  store.write('settings', { ...defaultSettings(), visionModel: 'qwen2.5vl:3b' });
  const server = createServer({ routes: createRoutes({}, {}, {}, undefined, { seesPerson: async () => false }) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const post = (headers) => fetch(`http://127.0.0.1:${port}/api/room/empty`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ imageBase64: Buffer.alloc(500_000).toString('base64') }) });
  try {
    assert.deepEqual(await (await post({ Origin: `http://127.0.0.1:${port}` })).json(), { empty: true });
    assert.equal((await post({ Origin: 'http://evil.test' })).status, 403);
  } finally {
    server.close();
  }
});

test('doors of a wardrobe, cabinet, closet or cupboard are furniture, not a way out of the room', () => {
  const furniture = ['wardrobe door', 'Cabinet door', 'closet door', 'cupboard doors', 'door of the wardrobe'];
  const text = JSON.stringify([door([100, 100, 200, 500]), ...furniture.map((label, i) => door([300 + i * 120, 100, 400 + i * 120, 500], { label }))]);
  assert.equal(parseDoors(text, 1000, 1000).length, 1);
});
