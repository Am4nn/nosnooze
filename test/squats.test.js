import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { classifyPerson } from '../public/js/logic/pose.js';
import { seePeople, startPresence } from '../public/js/logic/presence.js';
import { countSquat, startSquats } from '../public/js/logic/squats.js';
import { buildRoutine, startRoutine, stepRoutine } from '../public/js/logic/routine.js';
import { body, seededRng } from './helpers/body.js';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const standing = body();
const lying = json('./fixtures/poses/lying.json');
// The standing fixture's torso is 0.25 long with the hips at 0.5. Going down lowers the shoulders and hips together
// and turns the knees out, so the thighs are no longer upright.
const squat = (drop, kneeVisibility = 0.9) =>
  body({
    11: { y: 0.25 + drop },
    12: { y: 0.25 + drop },
    23: { y: 0.5 + drop },
    24: { y: 0.5 + drop },
    25: { x: 0.62, visibility: kneeVisibility },
    26: { x: 0.38, visibility: kneeVisibility },
  });
// 0.4 and 0.3 of the torso below standing.
const DEEP = 0.1;
const SHALLOW = 0.075;

// Feeds the same pose every 100 ms from `from` through `to` inclusive, read as presence reads a pose held still.
function feed(counter, pose, from, to, posture = classifyPerson(pose, 1).state) {
  for (let t = from; t <= to; t += 100) counter = countSquat(counter, pose, posture, 1, t);
  return counter;
}

test('a pose that reads sitting on its own goes by what presence read it as, so a step read standing is no squat', () => {
  let counter = feed(startSquats(), standing, 0, 900);
  counter = feed(counter, squat(DEEP), 1000, 1100, 'standing');
  assert.deepEqual([counter.phase, counter.count], ['up', 0]);
});

test('standing, down far enough with the knees in view, and standing again counts one squat', () => {
  let counter = feed(startSquats(), standing, 0, 900);
  counter = feed(counter, squat(DEEP), 1000, 1400);
  assert.deepEqual([counter.phase, counter.count], ['down', 0]);
  counter = feed(counter, standing, 1500, 1500);
  assert.deepEqual([counter.phase, counter.count], ['up', 1]);
});

test('bobbing less than the squat depth counts nothing', () => {
  let counter = feed(startSquats(), standing, 0, 900);
  for (let at = 1000; at < 6000; at += 1000) {
    counter = feed(counter, squat(SHALLOW), at, at + 400);
    counter = feed(counter, standing, at + 500, at + 900);
  }
  assert.equal(counter.count, 0);
});

test('losing the knees or lying down on the way does not count', () => {
  for (const lost of [squat(DEEP, 0.2), lying]) {
    let counter = feed(startSquats(), standing, 0, 900);
    counter = feed(counter, squat(DEEP), 1000, 1200);
    counter = feed(counter, lost, 1300, 1400);
    counter = feed(counter, standing, 1500, 1500);
    assert.equal(counter.count, 0);
  }
});

test('a frame with nobody in it changes nothing', () => {
  let counter = feed(startSquats(), standing, 0, 900);
  counter = feed(counter, squat(DEEP), 1000, 1200);
  assert.equal(countSquat(counter, null, null, 1, 1300), counter);
});

test('sinking into a seat slowly never counts: depth is measured from standing in the last 2 s only', () => {
  let counter = feed(startSquats(), standing, 0, 900);
  counter = feed(counter, squat(SHALLOW), 1000, 2900);
  counter = feed(counter, squat(DEEP), 3000, 6000);
  counter = feed(counter, standing, 6100, 6100);
  assert.equal(counter.count, 0);
});

// Pose numbers recorded in a real room, kept only on this laptop: walking about, standing behind a chair and moving it,
// sitting down on the bed and on a chair, lying down and getting up again. None of it is a squat. The person counted
// is the one presence follows, as on the alarm.
const recordings = ['replay', 'chair'].map((name) => ({ name, url: new URL(`../.tmp/recordings/${name}.json`, import.meta.url) }));
const toPose = (landmarks) => landmarks.map(([x, y, visibility]) => ({ x, y, visibility }));

test('walking, standing, sitting down and getting up in a real room never count a squat', (t) => {
  if (!recordings.every(({ url }) => existsSync(url))) return t.skip('no local recordings');
  for (const { name, url } of recordings) {
    const { w, h, frames } = json(url);
    const aspect = w / h;
    let tracker = startPresence(false);
    let counter = startSquats();
    for (const frame of frames) {
      const poses = frame.poses.filter((p) => p.lm).map((p) => toPose(p.lm));
      const seen = seePeople(tracker, poses, { aspect, bed: null, objects: frame.objects, nowMs: frame.t });
      tracker = seen.tracker;
      counter = countSquat(counter, seen.person, seen.posture, aspect, frame.t);
    }
    assert.equal(counter.count, 0, name);
  }
});

test('ten squats pass the squats step, nine do not', () => {
  let rs = startRoutine([{ type: 'squats', target: 10 }], 0);
  let t = 0;
  const frames = (person, state, ms) => {
    for (const end = t + ms; t < end; t += 100) rs = stepRoutine(rs, { state, person, posture: state, objects: [], aspect: 1 }, t);
  };
  for (let i = 0; i < 9; i++) {
    frames(standing, 'standing', 1000);
    frames(squat(DEEP), 'sitting', 500);
  }
  frames(standing, 'standing', 100);
  assert.deepEqual([rs.squats.count, rs.done], [9, false]);
  frames(squat(DEEP), 'sitting', 500);
  frames(standing, 'standing', 100);
  assert.equal(rs.done, true);
});

test('squats join the morning routine in a random place only when switched on', () => {
  const squatSteps = (steps) => steps.filter((s) => s.type === 'squats');
  for (let seed = 1; seed <= 20; seed++) {
    const steps = buildRoutine(seededRng(seed), { squats: true });
    assert.equal(steps.length, 4);
    assert.deepEqual(squatSteps(steps), [{ type: 'squats', target: 10 }]);
    assert.deepEqual(squatSteps(buildRoutine(seededRng(seed))), []);
  }
  const places = new Set(Array.from({ length: 20 }, (_, seed) => buildRoutine(seededRng(seed), { squats: true }).findIndex((s) => s.type === 'squats')));
  assert.ok(places.size > 3);
});
