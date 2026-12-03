import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-models-'));
process.env.DATA_DIR = dataDir;
const { createRoutes } = await import('../server/main.js');
const { modelFile, POSE_MODEL } = await import('../server/models.js');

const WEIGHTS = 'the expected weights';
const MODEL = { name: 'pose.onnx', url: 'https://models.example/pose.onnx', sha256: createHash('sha256').update(WEIGHTS).digest('hex') };
const models = join(dataDir, 'models');
const target = join(models, MODEL.name);
let asked;
let session;

const serving = (body, status = 200) => async (url, options) => {
  asked.push({ url, timed: options?.signal instanceof AbortSignal });
  return new Response(body, { status });
};
const routes = (fetchFile) => createRoutes({ current: () => session }, {}, {}, undefined, { poseModel: modelFile(MODEL, fetchFile) });
const call = (key, fetchFile = serving(WEIGHTS)) => routes(fetchFile).get(key)({}, {});

after(() => rmSync(dataDir, { recursive: true, force: true }));
beforeEach(() => {
  asked = [];
  session = null;
  rmSync(models, { recursive: true, force: true });
});

test('the pose model is the YOLO11 release, pinned by its hash', () => {
  assert.equal(POSE_MODEL.url, 'https://github.com/Am4nn/nosnooze-models/releases/download/v1/yolo11n-pose.onnx');
  assert.match(POSE_MODEL.sha256, /^[0-9a-f]{64}$/);
});

test('with no model downloaded there is nothing to serve', async () => {
  assert.deepEqual(await call('GET /api/models/pose'), { status: 404, json: { error: 'no pose model' } });
});

test('a download is fetched once, checked and put in place, and then served', async () => {
  assert.deepEqual(await call('POST /api/models/pose/download'), { status: 200, json: {} });
  assert.deepEqual(asked, [{ url: MODEL.url, timed: true }]);
  assert.equal(readFileSync(target, 'utf8'), WEIGHTS);
  assert.deepEqual(readdirSync(models), [MODEL.name]);
  assert.deepEqual(await call('GET /api/models/pose'), { status: 200, file: target });
});

test('a download that is not the expected file is deleted and reported', async () => {
  const answer = await call('POST /api/models/pose/download', serving('something else'));
  assert.equal(answer.status, 502);
  assert.match(answer.json.error, /not the expected file/);
  assert.deepEqual(readdirSync(models), []);
});

test('a failed request leaves nothing behind', async () => {
  const answer = await call('POST /api/models/pose/download', serving('missing', 404));
  assert.equal(answer.status, 502);
  assert.match(answer.json.error, /404/);
  assert.deepEqual(readdirSync(models), []);
});

test('a model already in place is kept when a new download fails', async () => {
  mkdirSync(models);
  writeFileSync(target, WEIGHTS);
  await call('POST /api/models/pose/download', serving('something else'));
  assert.equal(readFileSync(target, 'utf8'), WEIGHTS);
});

test('a file that is not the expected one is never served', async () => {
  mkdirSync(models);
  writeFileSync(target, 'another export');
  assert.deepEqual(await call('GET /api/models/pose'), { status: 404, json: { error: 'no pose model' } });
});

test('two clicks while one download runs fetch once', async () => {
  const gate = Promise.withResolvers();
  const slow = async (url) => {
    asked.push(url);
    await gate.promise;
    return new Response(WEIGHTS);
  };
  const r = routes(slow);
  const first = r.get('POST /api/models/pose/download')({}, {});
  const second = r.get('POST /api/models/pose/download')({}, {});
  gate.resolve();
  assert.deepEqual(await Promise.all([first, second]), [{ status: 200, json: {} }, { status: 200, json: {} }]);
  assert.equal(asked.length, 1);
});

test('nothing is downloaded while an alarm rings', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  assert.deepEqual(await call('POST /api/models/pose/download'), { status: 409, json: { error: 'an alarm is ringing' } });
  assert.deepEqual(asked, []);
  assert.equal(existsSync(models), false);
});
