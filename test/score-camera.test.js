import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { hipCentre } from '../public/js/logic/pose.js';
import { frameLine, roomLine } from '../public/js/logic/recording.js';
import { readRecording, replay, score, table } from '../tools/score-camera.js';
import { body } from './helpers/body.js';

const dir = mkdtempSync(join(tmpdir(), 'nosnooze-score-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const FRAME_MS = 50;
const SIZE = [1000, 1000];
const standing = (() => {
  const pose = body();
  const hips = hipCentre(pose);
  return pose.map((p) => ({ ...p, x: 0.5 + (p.x - hips.x) * 1.2, y: 0.6 + (p.y - hips.y) * 1.2 }));
})();
const asLandmarks = (pose) => pose.map(({ x, y, visibility }) => [x, y, visibility]);

// A guided run: nobody, then they come in and stand, stand behind something that hides them on one frame in four, go
// out for 4 s and come back.
function guidedRun() {
  const phases = [['empty', 20, () => false], ['toBehind', 40, () => true], ['behind', 40, (i) => i % 4 !== 1], ['out', 80, () => false], ['back', 60, () => true]];
  const frames = [];
  for (const [phase, count, seen] of phases) {
    for (let i = 0; i < count; i++) frames.push({ t: frames.length * FRAME_MS, phase, state: 'raw', poses: seen(i) ? [{ lm: asLandmarks(standing) }] : [], objects: [] });
  }
  return { w: SIZE[0], h: SIZE[1], frames };
}

test('a guided run is replayed through the page\'s logic and scored by its phases', () => {
  const file = join(dir, 'guided.json');
  writeFileSync(file, JSON.stringify(guidedRun()));
  const result = score(replay(readRecording(file)));
  assert.equal(result.minutes, (239 * FRAME_MS) / 60_000);
  // A frame hidden behind it is too short to be taken for them leaving, so the one flip is their coming back, shown once
  // it has lasted: once over 4.9 s of standing.
  assert.equal(Math.round(result.flips.standing), 12);
  assert.equal(result.flips.lying, null);
  assert.deepEqual(result.toUp, [1, 1]);
  assert.deepEqual(result.falseUps, { up: 0, standing: 0 });
  assert.deepEqual(result.away, [4]);
  assert.deepEqual(result.trips, [4]);
});

test('an older run with only summaries of its poses has nothing to replay, and a file without frames is empty', () => {
  const file = join(dir, 'summaries.json');
  writeFileSync(file, JSON.stringify({ w: 1280, h: 720, frames: [{ t: 0, state: 'away', poses: [{ hips: { x: 0.5, y: 0.5 } }], objects: [] }] }));
  assert.equal(readRecording(file), null);
  const photos = join(dir, 'photos.json');
  writeFileSync(photos, JSON.stringify({ photos: [] }));
  assert.deepEqual(readRecording(photos), []);
});

test('an alarm\'s recording is read with its room, and a frame the models had nothing new for keeps the last lists', () => {
  const bed = [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.3, y: 0.3 }];
  const presence = { state: 'standing', up: false, unseenInBed: false, bedMaybeTaken: false };
  const results = { poses: [standing], scores: [0.9], bedPoses: [], objects: [{ label: 'chair', score: 0.61, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }] };
  const lines = [
    { t: 0, video: 0 },
    roomLine(0, { bed, door: null }),
    ...Array.from({ length: 30 }, (_, i) => frameLine(i * FRAME_MS, { stage: 'ring', size: SIZE, results, again: i % 2 === 1, presence })),
  ];
  const file = join(dir, '2026-12-05T06-26-00.000Z.jsonl.gz');
  writeFileSync(file, Buffer.concat([gzipSync(`${lines.slice(0, 10).map((l) => JSON.stringify(l)).join('\n')}\n`), gzipSync(`${lines.slice(10).map((l) => JSON.stringify(l)).join('\n')}\n`)]));
  const frames = readRecording(file);
  assert.equal(frames.length, 30);
  assert.deepEqual(frames[0].room.bed, bed);
  assert.deepEqual(frames[0].objects, [{ label: 'chair', score: 0.61, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }]);
  assert.equal(frames[1].objects, frames[0].objects);
  assert.notEqual(frames[2].objects, frames[1].objects);
  assert.deepEqual(score(replay(frames)).toUp, [1]);
  // Batches in the wrong order, the last cut off as it was written: it reads up to its unfinished line, in time order.
  const batch = (from, to) => gzipSync(`${lines.slice(from, to).map((l) => JSON.stringify(l)).join('\n')}\n`);
  const cut = batch(20, 32);
  writeFileSync(file, Buffer.concat([batch(10, 20), batch(0, 10), cut.subarray(0, cut.length - 30)]));
  const read = readRecording(file);
  assert.ok(read.length >= 18 && read.length < 30, String(read.length));
  assert.deepEqual(read.map((frame) => frame.t), [...read.map((frame) => frame.t)].sort((a, b) => a - b));
  assert.deepEqual(read[0].room.bed, bed);
});

test('the table has a row a file, and says which had nothing to replay', () => {
  const result = { minutes: 1.5, flips: { all: 42.46, lying: 0, standing: null }, toUp: [3.44, null], falseUps: { up: 0, standing: 2 }, away: [15, 21.3], trips: [18.6] };
  assert.deepEqual(table([{ name: 'replay.json', result }, { name: 'empty.json', result: null }]).split('\n'), [
    'file                 min  flips/min   lying  standing            s to up  false up/stand away s',
    'replay.json          1.5       42.5     0.0         –              3.4 –             0/2 15.0 21.3 (18.6)',
    'empty.json  no keypoints to replay',
  ]);
});
