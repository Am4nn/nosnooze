import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startRecording } from '../public/js/recorder.js';

// Without a page there is no picture to record, so only the lines are sent, as they are beside it; the video's cases
// stand in a page's canvas, recorder and file reader.
const STARTED = '2026-12-05T06:26:00.000Z';
const realFetch = globalThis.fetch;
// Stopped whatever a case left them doing, so no timer outlives it.
const started = [];
afterEach(() => {
  for (const rec of started.splice(0)) rec.stop();
  globalThis.fetch = realFetch;
  for (const name of ['document', 'MediaRecorder', 'FileReader']) delete globalThis[name];
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
function recording(answer, video = {}) {
  const sent = [];
  const told = { kept: 0, ended: [], warned: [] };
  globalThis.fetch = async (path, { body }) => (sent.push({ path, body }), answer(path));
  const log = { info: () => {}, warn: (event, fields) => event !== 'recording video failed' && told.warned.push([event, fields]) };
  const rec = startRecording({ video, startedAt: STARTED, clock: (now) => now, log, onKept: () => told.kept++, onEnded: (deleted) => told.ended.push(deleted) });
  started.push(rec);
  const batches = () => sent.filter((s) => s.path.endsWith('frames')).map((s) => JSON.parse(s.body).lines.map((line) => line.t));
  return { rec, sent, told, batches };
}
const answering = (...statuses) => () => new Response('{}', { status: statuses.shift() ?? 200 });

test('the recording counts as kept only once the server has taken something in', async () => {
  const { rec, told } = recording(answering(200));
  rec.add({ t: 0 });
  assert.equal(told.kept, 0);
  rec.stop();
  await settle();
  assert.equal(told.kept, 1);
});

test('refused, the recording ends at once: nothing more is sent, and it says whether its recordings were deleted', async () => {
  for (const [status, deleted] of [[403, false], [409, false], [410, true], [507, false]]) {
    const { rec, sent, told } = recording(answering(status));
    rec.add({ t: 0 });
    rec.stop();
    await settle();
    rec.add({ t: 33 });
    rec.stop();
    await settle();
    assert.deepEqual([sent.length, told.kept, told.ended, told.warned], [1, 0, [deleted], []], `status ${status}`);
  }
});

// Each batch is sent as the recording stops, which a recording may do more than once.
async function sendBatches(rec, count) {
  for (let t = 0; t < count; t++) {
    rec.add({ t });
    rec.stop();
    await settle();
  }
}

test('another failure loses that upload only, said once, and a success between failures starts their count over', async () => {
  const { rec, batches, told } = recording(answering(500, 500, 200, 500, 500));
  await sendBatches(rec, 6);
  assert.deepEqual([batches(), told.ended, told.warned], [[[0], [1], [2], [3], [4], [5]], [], [['recording dropped', { what: 'frames', status: 500 }]]]);
});

test('three failures in a row, of any kind, end the recording', async () => {
  const { rec, batches, told } = recording(answering(500, 502, 500));
  await sendBatches(rec, 5);
  assert.deepEqual([batches(), told.ended], [[[0], [1], [2]], [false]]);
});

test('uploads go one at a time, in order, and past six waiting the next batch is dropped', async () => {
  let release;
  const { rec, batches, told } = recording(() => new Promise((resolve) => (release = resolve)));
  const big = 'x'.repeat(400_000);
  for (let t = 0; t < 9; t++) rec.add({ t, big });
  await settle();
  // One sent, six waiting behind it, the eighth batch dropped.
  assert.equal(batches().length, 1);
  assert.deepEqual(told.warned, [['recording dropped', { what: 'frames', status: 'behind' }]]);
  for (let i = 0; i < 7; i++) {
    release(new Response('{}'));
    await settle();
  }
  assert.deepEqual(batches(), [[0], [1], [2], [3], [4], [5], [6]]);
});

function fakePage() {
  const recorders = [];
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), captureStream: () => ({ getTracks: () => [] }) }) };
  globalThis.MediaRecorder = class {
    static isTypeSupported = () => true;
    state = 'inactive';
    constructor() {
      recorders.push(this);
    }
    start() {
      this.state = 'recording';
      this.onstart();
    }
    stop() {
      this.state = 'inactive';
    }
  };
  globalThis.FileReader = class {
    readAsDataURL(blob) {
      blob.arrayBuffer().then((bytes) => {
        this.result = `data:video/webm;base64,${Buffer.from(bytes).toString('base64')}`;
        this.onload();
      });
    }
  };
  return recorders;
}

test('a 5 s chunk goes in pieces the server takes, and one slow upload does not end the video, while a server far behind does', async () => {
  const recorders = fakePage();
  let stalled = null;
  const { sent, told } = recording(
    (path) => (stalled ? new Promise((resolve) => (stalled = resolve)) : new Response(path.endsWith('video') ? '{"part":0}' : '{}')),
    { videoWidth: 1280, videoHeight: 720 },
  );
  const [recorder] = recorders;
  // About 5 s at 1 Mbps.
  const chunk = () => recorder.ondataavailable({ data: new Blob([Buffer.alloc(650_000)]) });
  chunk();
  await settle();
  stalled = true;
  for (let i = 0; i < 3; i++) chunk();
  await settle();
  assert.equal(recorder.state, 'recording');
  const resume = stalled;
  stalled = null;
  resume(new Response('{}'));
  await settle();
  await settle();
  const pieces = sent.filter((s) => s.path.endsWith('video'));
  assert.equal(pieces.length, 8);
  assert.ok(pieces.every((s) => s.body.length < 1_000_000));
  assert.deepEqual([recorder.state, told.warned], ['recording', []]);
  // Stuck for good, the queue fills and the video ends; the lines go on.
  stalled = true;
  for (let i = 0; i < 5; i++) chunk();
  await settle();
  assert.deepEqual([recorder.state, told.warned], ['inactive', [['recording dropped', { what: 'video', status: 'behind' }]]]);
});
