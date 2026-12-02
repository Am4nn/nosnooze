import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hipCentre, midpoint } from '../public/js/logic/pose.js';
import { seePeople, startPresence } from '../public/js/logic/presence.js';
import { bedZoneOrSeen, boxPolygon, emptyRoom, smoothBed } from '../public/js/logic/room.js';
import { liesInBed, startRoutine, stepRoutine } from '../public/js/logic/routine.js';
import { body, seededRng, widen, WIDE } from './helpers/body.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/poses/${name}.json`, import.meta.url), 'utf8'));
const FRAME_MS = 33;
const BED_BOX = { x: 0.3, y: 0.4, w: 0.4, h: 0.3 };
const BED = boxPolygon(BED_BOX);
const LIMBS = [13, 14, 15, 16, 25, 26, 27, 28];

// Elbows this share of the torso out from the shoulders, and arms and legs seen this clearly.
function looks(pose, { upperArm, visibility }) {
  const shoulders = midpoint(pose[11], pose[12]);
  const hips = hipCentre(pose);
  return pose.map((p, i) => {
    const elbow = i === 13 || i === 14 ? { x: pose[i - 2].x + upperArm * (hips.x - shoulders.x), y: pose[i - 2].y + upperArm * (hips.y - shoulders.y) } : {};
    return LIMBS.includes(i) ? { ...p, ...elbow, visibility } : p;
  });
}
// The typical real person lying in bed, and the typical phantom on a rumpled blanket.
const REAL = { upperArm: 0.44, visibility: 0.76 };
const FAINT = { upperArm: 0.23, visibility: 0.52 };

// Moves a pose so its hips sit at (x, y), scaled about them.
function place(pose, x, y, scale = 1) {
  const hips = hipCentre(pose);
  return pose.map((p) => ({ ...p, x: x + (p.x - hips.x) * scale, y: y + (p.y - hips.y) * scale }));
}
const standingAt = (x, y, scale = 1.2) => place(body(), x, y, scale);
const lyingAt = (x, y, scale = 1, look = REAL) => place(looks(fixture('lying'), look), x, y, scale);
const sittingAt = (x, y, scale = 0.8) => place(looks(fixture('sitting'), REAL), x, y, scale);
// A phantom shaped like a real body, so only where it appears gives it away.
const PHANTOM = lyingAt(0.45, 0.55, 0.9);
// The pose model misses it on one frame in ten.
const flicker = (i) => (i % 10 === 9 ? [] : [PHANTOM]);
const between = (a, b, n) => Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / (n - 1), y: a.y + ((b.y - a.y) * i) / (n - 1) }));
const repeat = (n, poses) => Array.from({ length: n }, () => poses);

// One list of poses per frame, an empty one where the pose model found nothing; returns what each frame saw.
function watch(tracker, frames, bed = BED) {
  return frames.map((poses, i) => {
    const seen = seePeople(tracker, poses, { aspect: 1, bed, nowMs: i * FRAME_MS });
    tracker = seen.tracker;
    return seen;
  });
}

test('a phantom in the bed after they stood up and left is nobody, whichever door they left by', () => {
  const desk = { x: 0.9, y: 0.3 };
  const byTheBedHead = { x: 0.2, y: 0.42 };
  const acrossTheRoom = { x: 0.95, y: 0.6 };
  for (const exit of [byTheBedHead, acrossTheRoom]) {
    const inRoom = between(desk, exit, 40).map((at, i) => [...flicker(i), standingAt(at.x, at.y)]);
    const gone = Array.from({ length: 450 }, (_, i) => flicker(i));
    const seen = watch(startPresence(true), [...inRoom, ...gone]);
    assert.ok(seen.slice(0, 40).every((s) => s.state === 'standing'));
    assert.ok(seen.slice(40).every((s) => s.state === 'away' && s.person === null));
    assert.equal(seen.at(-1).tracker.bedOccupied, false);
  }
});

test('lying down onto the bed counts through short dropouts, and staying there restarts the routine', () => {
  const standing = between({ x: 0.95, y: 0.45 }, { x: 0.8, y: 0.45 }, 16).map((at) => [standingAt(at.x, at.y)]);
  const sitting = between({ x: 0.79, y: 0.45 }, { x: 0.7, y: 0.5 }, 10).map((at) => [sittingAt(at.x, at.y)]);
  const lying = between({ x: 0.69, y: 0.5 }, { x: 0.55, y: 0.55 }, 15).map((at) => [lyingAt(at.x, at.y)]);
  const moving = [...standing, ...sitting, ...lying].map((poses, i) => (i % 7 === 3 || (i >= 30 && i < 34) ? [] : poses));
  const frames = [...moving, ...repeat(120, [lyingAt(0.55, 0.55)])];
  const rng = seededRng(1);
  let rs = startRoutine([{ type: 'drink' }], 0);
  let tracker = startPresence(true);
  const seen = frames.map((poses, i) => {
    const s = seePeople(tracker, poses, { aspect: 1, bed: BED, nowMs: i * FRAME_MS });
    tracker = s.tracker;
    rs = stepRoutine(rs, { state: s.state, person: s.person, objects: [], aspect: 1, bed: BED }, i * FRAME_MS, rng);
    return s;
  });
  assert.ok(seen.every((s, i) => frames[i].length === 0 || s.state !== 'away'));
  assert.equal(seen.at(-1).state, 'lying');
  assert.equal(tracker.bedOccupied, true);
  assert.equal(rs.restarts, 1);
});

test('at the ring someone lying in the bed is in bed, and still is after a dropout under the covers', () => {
  const inBed = lyingAt(0.55, 0.55);
  const seen = watch(startPresence(true), [[inBed], ...repeat(60, []), [inBed]]);
  assert.equal(seen[0].person, inBed);
  assert.ok(liesInBed(seen[0].state, seen[0].person, BED));
  assert.equal(seen.at(-1).state, 'lying');
  assert.equal(seen.at(-1).tracker.bedOccupied, true);
});

test('a phantom larger than the real person standing beside it: the person is chosen and the bed stays free', () => {
  const big = lyingAt(0.45, 0.55, 1.4);
  const person = standingAt(0.9, 0.45, 1);
  for (const frame of [[big, person], [person, big]]) {
    const seen = watch(startPresence(false), repeat(30, frame));
    assert.ok(seen.every((s) => s.person === person && s.state === 'standing'));
    assert.equal(seen.at(-1).tracker.bedOccupied, false);
  }
});

test('a tiny phantom sitting in the bed is nobody', () => {
  const tiny = place(looks(fixture('sitting'), REAL), 0.5, 0.55, 0.3);
  assert.ok(watch(startPresence(false), repeat(30, [tiny])).every((s) => s.state === 'away' && s.person === null));
});

test('standing in the bed area is always someone', () => {
  const making = standingAt(0.5, 0.55);
  assert.ok(watch(startPresence(false), repeat(10, [making])).every((s) => s.state === 'standing'));
});

test('with no map yet, the bed the detector sees keeps a phantom from reading as someone in the room', () => {
  const bed = bedZoneOrSeen(emptyRoom(), smoothBed(null, [{ label: 'bed', score: 0.9, box: BED_BOX }]));
  assert.ok(watch(startPresence(false), repeat(45, [PHANTOM]), bed).every((s) => s.state === 'away'));
});

test('a pose in the bed carries on from them only within a step that grows with the time unseen, for half a second', () => {
  const { tracker } = seePeople(startPresence(false), [standingAt(0.8, 0.45)], { aspect: 1, bed: BED, nowMs: 0 });
  const after = (dx, nowMs) => seePeople(tracker, [sittingAt(0.8 - dx, 0.45)], { aspect: 1, bed: BED, nowMs }).state;
  assert.equal(after(0.035, 33), 'sitting');
  assert.equal(after(0.045, 33), 'away');
  assert.equal(after(0.1, 300), 'sitting');
  assert.equal(after(0.13, 300), 'away');
  assert.equal(after(0.03, 600), 'away');
});

test('the step is a true distance, so in a wide picture it is narrower across', () => {
  const { tracker } = seePeople(startPresence(false), [widen(standingAt(0.8, 0.45))], { aspect: WIDE, bed: BED, nowMs: 0 });
  // These moves are 0.035 and 0.045 of the true frame, only about 0.02 and 0.025 of the picture's width.
  const after = (dx) => seePeople(tracker, [widen(sittingAt(0.8 - dx, 0.45))], { aspect: WIDE, bed: BED, nowMs: 33 }).state;
  assert.equal(after(0.035), 'sitting');
  assert.equal(after(0.045), 'away');
});

test('with no bed to go by, nothing is dropped and the largest body is chosen', () => {
  const see = (poses) => seePeople(startPresence(false), poses, { aspect: 1, bed: null, nowMs: 0 });
  const faint = lyingAt(0.45, 0.55, 1, FAINT);
  assert.deepEqual([see([PHANTOM]).state, see([faint]).state], ['lying', 'lying']);
  const sitting = fixture('sitting');
  const small = fixture('standing-small');
  const profile = fixture('sitting-profile');
  const chosen = see([small, sitting]);
  assert.deepEqual([chosen.state, chosen.person], ['sitting', sitting]);
  assert.equal(see([sitting, small]).person, sitting);
  assert.equal(see([small, profile]).person, profile);
  const unseen = fixture('standing').map((p) => ({ ...p, visibility: 0.1 }));
  assert.equal(see([unseen, sitting]).person, sitting);
  assert.deepEqual([see([unseen]).state, see([unseen]).person], ['away', null]);
  assert.deepEqual([see([]).state, see([]).person], ['away', null]);
});

test('a phantom with faint limbs and short upper arms is nobody, even with the bed taken at the ring', () => {
  const faintLimbs = lyingAt(0.55, 0.55, 1, { ...REAL, visibility: FAINT.visibility });
  const shortArms = lyingAt(0.55, 0.55, 1, { ...REAL, upperArm: FAINT.upperArm });
  for (const phantom of [lyingAt(0.55, 0.55, 1, FAINT), faintLimbs, shortArms]) {
    const seen = watch(startPresence(true), repeat(45, [phantom]));
    assert.ok(seen.every((s) => s.state === 'away' && s.person === null));
    assert.equal(seen.at(-1).tracker.bedOccupied, true);
  }
});

test('a body that looks real is someone in bed, and one faint frame among good ones does not drop them', () => {
  const real = lyingAt(0.55, 0.55);
  const faint = lyingAt(0.55, 0.55, 1, FAINT);
  assert.ok(watch(startPresence(true), [...repeat(20, [real]), [faint], ...repeat(20, [real])]).every((s) => s.state === 'lying'));
});

test('one good frame among faint ones does not make a phantom someone', () => {
  const real = lyingAt(0.55, 0.55);
  const faint = lyingAt(0.55, 0.55, 1, FAINT);
  assert.ok(watch(startPresence(true), [...repeat(20, [faint]), [real], ...repeat(20, [faint])]).every((s) => s.state === 'away'));
});

test('standing, or out of the bed, a pose is never judged by its limbs', () => {
  const standing = place(looks(body(), FAINT), 0.5, 0.55);
  const sittingOut = place(looks(fixture('sitting'), FAINT), 0.9, 0.45, 0.8);
  assert.ok(watch(startPresence(false), repeat(10, [standing])).every((s) => s.state === 'standing'));
  assert.ok(watch(startPresence(false), repeat(10, [sittingOut])).every((s) => s.state === 'sitting'));
});
