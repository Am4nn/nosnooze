import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hipCentre, midpoint } from '../public/js/logic/pose.js';
import { MIN_HOLD_MS, seePeople, startPresence, UP_HOLD_MS } from '../public/js/logic/presence.js';
import { bedZoneOrSeen, boxPolygon, emptyRoom, smoothBed } from '../public/js/logic/room.js';
import { quickCheck, startRecheck } from '../public/js/logic/quick-check.js';
import { liesInBed, LYING_RESTART_MS, startRoutine, stepRoutine, WASHROOM_AWAY_MS } from '../public/js/logic/routine.js';
import { lieVerdict } from '../public/js/logic/setup.js';
import { roomQuiet, trackAbsence } from '../public/js/logic/volume.js';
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
// Frames enough to stand for UP_HOLD_MS.
const HELD = Math.ceil(UP_HOLD_MS / FRAME_MS) + 1;
// An empty chair close to the camera, so larger than them, that the pose model reads as someone sitting, and on one
// frame in thirteen, under half a second apart, as someone standing.
const CHAIR_AT = { x: 0.88, y: 0.8 };
const chairStands = (i) => i % 13 === 7;
const chair = (i) => (chairStands(i) ? standingAt(CHAIR_AT.x, CHAIR_AT.y, 1.3) : sittingAt(CHAIR_AT.x, CHAIR_AT.y, 1.1));
const detected = (label, box) => ({ label, score: 0.5, box });

// One list of poses per frame, an empty one where the pose model found nothing; returns what each frame saw.
function watch(tracker, frames, { bed = BED, objects = [], aspect = 1, bedPoses = [], fromMs = 0 } = {}) {
  return frames.map((poses, i) => {
    const seen = seePeople(tracker, poses, { aspect, bed, objects, bedPoses, nowMs: fromMs + i * FRAME_MS });
    tracker = seen.tracker;
    return seen;
  });
}

// Presence, a washroom step and the empty-room count, wired as the alarm page wires them; what each frame left behind.
function morning(frames, tracker = startPresence(true)) {
  const rng = seededRng(1);
  let rs = startRoutine([{ type: 'washroom' }], 0);
  let absence = { since: null, flipAt: null };
  return frames.map((poses, i) => {
    const nowMs = i * FRAME_MS;
    const seen = seePeople(tracker, poses, { aspect: 1, bed: BED, objects: [], nowMs });
    tracker = seen.tracker;
    rs = stepRoutine(rs, { state: seen.state, person: seen.person, objects: [], aspect: 1, bed: BED }, nowMs, rng);
    absence = trackAbsence(absence, seen.state === 'away' && !seen.bedMaybeTaken, nowMs);
    return { ...seen, rs, absence };
  });
}
const framesFor = (ms) => Math.ceil(ms / FRAME_MS);
// Frames after a change that still show what they were doing: it shows once the last frame of the old state is
// MIN_HOLD_MS old.
const HOLD = framesFor(MIN_HOLD_MS) - 1;
// A pose that changes all at once shows a frame or two later still, as the smoothed one catches up.
const SETTLE = HOLD + 2;

// Standing there long enough to be up, so a pose there that is not standing carries on from them.
function stood(pose, aspect = 1) {
  const seen = watch(startPresence(false), repeat(HELD, [pose]), { aspect });
  return { tracker: seen.at(-1).tracker, nowMs: (HELD - 1) * FRAME_MS };
}

test('a phantom in the bed after they stood up and left is nobody, whichever door they left by', () => {
  const desk = { x: 0.9, y: 0.3 };
  const byTheBedHead = { x: 0.2, y: 0.42 };
  const acrossTheRoom = { x: 0.95, y: 0.6 };
  for (const exit of [byTheBedHead, acrossTheRoom]) {
    const inRoom = between(desk, exit, 40).map((at, i) => [...flicker(i), standingAt(at.x, at.y)]);
    const gone = Array.from({ length: 450 }, (_, i) => flicker(i));
    const seen = watch(startPresence(true), [...inRoom, ...gone]);
    assert.ok(seen.slice(0, 40 + HOLD).every((s) => s.state === 'standing'));
    assert.ok(seen.slice(40 + HOLD).every((s) => s.state === 'away' && s.person === null && !s.unseenInBed));
    assert.equal(seen.at(-1).tracker.bedOccupied, false);
  }
});

test('lying under the covers, frames that find nobody keep them lying in bed: no away, no washroom trip, no empty room', () => {
  const asleep = lyingAt(0.55, 0.55);
  const covered = lyingAt(0.55, 0.55, 1, FAINT);
  // For two minutes the pose model finds them for a second, then for a second only a faint body now and then, or for three
  // seconds nobody at all.
  const faintly = Array.from({ length: 30 }, (_, i) => (i % 2 ? [] : [covered]));
  const beat = [...repeat(30, [asleep]), ...faintly, ...repeat(30, [asleep]), ...repeat(90, [])];
  const frames = Array.from({ length: 4000 }, (_, i) => beat[i % beat.length]);
  const seen = morning(frames);
  assert.ok(seen.every((s) => s.state === 'lying'));
  const unseen = seen.filter((s) => s.unseenInBed);
  assert.ok(unseen.length > 1000);
  // The pose they were last seen lying with, kept only so the logic knows where they lie.
  seen.forEach((s, i) => s.unseenInBed && assert.equal(s.person, seen.findLast((t, j) => j < i && !t.unseenInBed).person));
  assert.ok(unseen.every((s) => liesInBed(s.state, s.person, BED)));
  assert.ok(seen.every((s) => s.rs.awaySinceMs === null && s.rs.awayFlipMs === null && s.rs.awayMs === null));
  assert.ok(seen.every((s) => s.absence.since === null && s.absence.flipAt === null));
  assert.equal(seen.at(-1).rs.restarts, 1);
});

test('lying in bed for LYING_RESTART_MS restarts the routine even when the pose model loses them after a moment', () => {
  const seen = morning([...repeat(25, [lyingAt(0.55, 0.55)]), ...repeat(framesFor(LYING_RESTART_MS) + 10, [])]);
  const restartAt = seen.findIndex((s) => s.rs.restarts === 1);
  assert.ok(restartAt > 25 && seen[restartAt].unseenInBed);
  assert.ok(restartAt * FRAME_MS >= LYING_RESTART_MS);
});

test('a washroom trip counts from the moment they are taken to be gone, and standing at all ends the hold in bed', () => {
  const bedside = standingAt(0.8, 0.45);
  const toDoor = between({ x: 0.8, y: 0.45 }, { x: 0.95, y: 0.4 }, 20).map((at) => [standingAt(at.x, at.y)]);
  const gone = framesFor(WASHROOM_AWAY_MS) + 30;
  // Coming back has to last PRESENCE_DEBOUNCE_MS to count.
  const back = repeat(90, [standingAt(0.95, 0.4)]);
  const frames = [...repeat(30, [lyingAt(0.55, 0.55)]), ...repeat(HELD, [bedside]), ...toDoor, ...repeat(gone, []), ...back];
  const seen = morning(frames);
  const goneAt = 30 + HELD + toDoor.length;
  assert.ok(seen.slice(goneAt + HOLD, goneAt + gone).every((s) => s.state === 'away' && !s.unseenInBed && s.person === null));
  assert.equal(seen.find((s) => s.rs.awaySinceMs !== null).rs.awaySinceMs, (goneAt + HOLD) * FRAME_MS);
  assert.deepEqual([seen.at(-1).rs.done, seen.at(-1).rs.restarts], [true, 0]);
  // Standing for less than UP_HOLD_MS and then out of view is away, not held in bed, so it is never taken for lying back down.
  const early = morning([...repeat(30, [lyingAt(0.55, 0.55)]), ...repeat(10, [bedside]), ...repeat(200, [])]);
  assert.ok(early.slice(40 + HOLD).every((s) => s.state === 'away' && !s.unseenInBed));
  assert.equal(early.at(-1).rs.restarts, 0);
});

test('only lying counts: sitting on the bed and then not seen is away, as before', () => {
  const perched = sittingAt(0.6, 0.55);
  const seen = morning([...repeat(30, [perched]), ...repeat(30, [])]);
  assert.ok(seen.slice(0, 30).every((s) => s.state === 'sitting'));
  assert.ok(seen.slice(30 + HOLD).every((s) => s.state === 'away' && !s.unseenInBed && s.person === null));
});

test('a re-check is held by nobody it has not seen lying for a while: an empty bed or a moment of lying counts as up; someone lying and then lost under the covers takes it full screen', () => {
  const look = (frames) => {
    let tracker = startPresence(true);
    let check = startRecheck(0);
    for (const [i, poses] of frames.entries()) {
      const seen = seePeople(tracker, poses, { aspect: 1, bed: BED, objects: [], nowMs: i * FRAME_MS });
      tracker = seen.tracker;
      check = quickCheck(check, { ...seen, bed: BED, lit: true }, i * FRAME_MS);
      if (check.decision) return [check.decision, check.why];
    }
    return check.up;
  };
  assert.equal(look(repeat(framesFor(11_000), [])), 'bed empty');
  assert.equal(look([...repeat(10, [lyingAt(0.55, 0.55)]), ...repeat(framesFor(11_000), [])]), 'bed empty');
  assert.deepEqual(look([...repeat(30, [lyingAt(0.55, 0.55)]), ...repeat(framesFor(11_000), [])]), ['escalate', 'in bed']);
});

test('lying down onto the bed counts through short dropouts, and staying there restarts the routine', () => {
  const standing = between({ x: 0.95, y: 0.45 }, { x: 0.8, y: 0.45 }, 40).map((at) => [standingAt(at.x, at.y)]);
  const sitting = between({ x: 0.79, y: 0.45 }, { x: 0.7, y: 0.5 }, 10).map((at) => [sittingAt(at.x, at.y)]);
  const lying = between({ x: 0.69, y: 0.5 }, { x: 0.55, y: 0.55 }, 15).map((at) => [lyingAt(at.x, at.y)]);
  const moving = [...standing, ...sitting, ...lying].map((poses, i) => (i % 7 === 3 || (i >= 54 && i < 58) ? [] : poses));
  const frames = [...moving, ...repeat(120, [lyingAt(0.55, 0.55)])];
  const rng = seededRng(1);
  let rs = startRoutine([{ type: 'drink' }], 0);
  let tracker = startPresence(true);
  const seen = frames.map((poses, i) => {
    const s = seePeople(tracker, poses, { aspect: 1, bed: BED, objects: [], nowMs: i * FRAME_MS });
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
  const seen = watch(startPresence(true), [[inBed], ...repeat(60, []), ...repeat(HOLD + 1, [inBed])]);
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
  assert.ok(watch(startPresence(false), repeat(45, [PHANTOM]), { bed }).every((s) => s.state === 'away'));
});

// Followed: the pose is taken for them. One frame does not change what they are taken to be doing, so that is what shows.
const follows = (tracker, pose, { aspect = 1, nowMs }) => seePeople(tracker, [pose], { aspect, bed: BED, objects: [], nowMs }).tracker.track.atMs === nowMs;

test('a pose in the bed carries on from them only within a step that grows with the time unseen, for half a second', () => {
  const { tracker, nowMs } = stood(standingAt(0.8, 0.45));
  const after = (dx, gapMs) => follows(tracker, sittingAt(0.8 - dx, 0.45), { nowMs: nowMs + gapMs });
  assert.equal(after(0.035, 33), true);
  assert.equal(after(0.045, 33), false);
  assert.equal(after(0.1, 300), true);
  assert.equal(after(0.13, 300), false);
  assert.equal(after(0.03, 600), false);
});

test('the step is a true distance, so in a wide picture it is narrower across', () => {
  const { tracker, nowMs } = stood(widen(standingAt(0.8, 0.45)), WIDE);
  // These moves are 0.035 and 0.045 of the true frame, only about 0.02 and 0.025 of the picture's width.
  const after = (dx) => follows(tracker, widen(sittingAt(0.8 - dx, 0.45)), { aspect: WIDE, nowMs: nowMs + 33 });
  assert.equal(after(0.035), true);
  assert.equal(after(0.045), false);
});

test('with no bed to go by, a pose that is not standing still has to carry on from them, and the largest standing body is chosen', () => {
  const see = (poses) => seePeople(startPresence(false), poses, { aspect: 1, bed: null, objects: [], nowMs: 0 });
  assert.deepEqual([see([PHANTOM]).state, see([fixture('sitting')]).state], ['away', 'away']);
  const standing = fixture('standing');
  const small = fixture('standing-small');
  assert.equal(see([small, standing]).person, standing);
  assert.equal(see([standing, small]).person, standing);
  assert.equal(see([small, fixture('sitting')]).person, small);
  const unseen = standing.map((p) => ({ ...p, visibility: 0.1 }));
  assert.equal(see([unseen, small]).person, small);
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
  const sat = watch(startPresence(false), [...repeat(HELD, [standingAt(0.9, 0.45)]), ...repeat(SETTLE + 10, [sittingOut])]).slice(HELD + SETTLE);
  assert.ok(sat.every((s) => s.state === 'sitting'));
});

test('an empty chair read as someone is nobody from the first frame, standing now and then, and after someone walks past it and leaves', () => {
  const walk = [...repeat(HELD, { x: 0.98, y: 0.78 }), ...between({ x: 0.98, y: 0.78 }, { x: 0.6, y: 0.82 }, 25)].map((at) => standingAt(at.x, at.y, 1));
  const frames = Array.from({ length: 200 + walk.length }, (_, i) => [chair(i), ...(walk[i - 100] ? [walk[i - 100]] : [])]);
  // Someone coming or going shows once that has lasted, and their going a chair's frame of standing later at most; the
  // chair's single frames of standing never show.
  const seen = watch(startPresence(false), frames);
  seen.forEach((s, i) => {
    if (i >= 100 + HOLD && walk[i - 100]) return assert.equal(s.person, walk[i - 100], `frame ${i}`);
    if (i >= 100 && i < 100 + walk.length + HOLD + 13) return;
    assert.equal(s.state, 'away', `frame ${i}`);
    assert.equal(s.up, false, `frame ${i}`);
  });
});

test('behind a chair with a phantom beside them as faint, they stay the one standing and up; once they walk out, the phantom never stands and they are away', () => {
  // Hips and knees seen this clearly, feet hidden by the chair.
  const legsSeen = (pose, knees) => pose.map((p, i) => (i === 25 || i === 26 ? { ...p, visibility: knees } : i === 27 || i === 28 ? { ...p, visibility: 0.1 } : i === 23 || i === 24 ? { ...p, visibility: 0.52 } : p));
  // Their knees now and then too faint to stand on, where the phantom's are clear enough to stand on, a frame at a time.
  const behind = [0.55, 0.47, 0.6, 0.38, 0.52, 0.44, 0.58, 0.47, 0.5, 0.62, 0.45, 0.55, 0.48];
  const faint = [0.45, 0.47, 0.49, 0.46, 0.48, 0.5, 0.45, 0.47, 0.49, 0.46, 0.48, 0.5, 0.52];
  const chairAt = { x: 0.6, y: 0.45 };
  const phantom = (i) => legsSeen(standingAt(chairAt.x + 0.025, chairAt.y, 1.1), faint[i % faint.length]);
  const stay = Array.from({ length: 3 * HELD }, (_, i) => [legsSeen(standingAt(chairAt.x, chairAt.y), behind[i % behind.length]), phantom(i)]);
  const walk = between(chairAt, { x: 0.2, y: 0.45 }, 30).map((at, i) => [legsSeen(standingAt(at.x, at.y), 0.7), phantom(stay.length + i)]);
  const left = stay.length + walk.length;
  const alone = Array.from({ length: 300 }, (_, i) => [phantom(left + i)]);
  const seen = watch(startPresence(false), [...stay, ...walk, ...alone]);
  seen.slice(0, left).forEach((s, i) => assert.notEqual(s.person, [...stay, ...walk][i][1], `frame ${i}`));
  assert.ok(seen.slice(0, left).every((s) => s.state === 'standing'));
  assert.ok(seen.slice(left - 12, left).every((s) => s.up));
  assert.ok(seen.slice(left).every((s) => !s.up));
  // Their going shows once that has lasted, a phantom's frame of standing later at most.
  assert.ok(seen.slice(left + HOLD + faint.length).every((s) => s.state === 'away'));
});

test('someone who walks in and sits down stays someone, while an empty chair elsewhere stands now and then', () => {
  const walkIn = between({ x: 0.98, y: 0.45 }, { x: 0.85, y: 0.45 }, HELD).map((at) => standingAt(at.x, at.y));
  const sat = sittingAt(0.85, 0.45);
  const frames = [...walkIn, ...repeat(300, sat)].map((pose, i) => [chair(i), pose]);
  const seen = watch(startPresence(false), frames).slice(HELD + SETTLE);
  assert.ok(seen.every((s) => s.state === 'sitting' && s.person === sat));
});

test('sitting after they were lost for over half a second is nobody until they stand up for a moment', () => {
  const sat = sittingAt(0.85, 0.45);
  const seen = watch(startPresence(false), [...repeat(HELD, [standingAt(0.85, 0.45)]), ...repeat(20, []), ...repeat(HOLD + 1, [sat]), ...repeat(HELD, [standingAt(0.85, 0.45)]), ...repeat(SETTLE + 1, [sat])]);
  assert.deepEqual([seen[HELD + 20 + HOLD].state, seen.at(-1).state], ['away', 'sitting']);
});

test('they are up once they have stood for UP_HOLD_MS, through a dropped frame or a moment read sitting, but not through sitting, and only on a frame that read them standing', () => {
  const stand = [standingAt(0.8, 0.45)];
  const sit = [sittingAt(0.8, 0.45)];
  const up = (frames) => watch(startPresence(true), frames).map((s) => s.up);
  const held = up(repeat(HELD, stand));
  assert.deepEqual(held.slice(-2), [false, true]);
  assert.equal(up([...repeat(10, stand), [], ...repeat(HELD - 11, stand)]).at(-1), true);
  assert.equal(up([...repeat(10, stand), ...repeat(HOLD - 1, sit), ...repeat(HELD - 9 - HOLD, stand)]).at(-1), true);
  assert.equal(up([...repeat(10, stand), ...repeat(SETTLE + 1, sit), ...repeat(HELD - 1, stand)]).at(-1), false);
  // Up, a frame that found nobody or read them sitting still shows them standing, but not up, and the first undrawn.
  const moment = watch(startPresence(true), [...repeat(HELD, stand), [], sit, sit]).slice(-3);
  assert.deepEqual(moment.map((s) => [s.state, s.up]), [['standing', false], ['standing', false], ['standing', false]]);
  assert.equal(moment[0].person, null);
});

test('a pose in the bed that does not count, or a person the detector sees on it, may be them asleep, so the room never goes quiet', () => {
  const faint = lyingAt(0.55, 0.55, 1, FAINT);
  const unclear = lyingAt(0.55, 0.55).map((p, i) => (i === 11 || i === 12 ? { ...p, visibility: 0.2 } : p));
  const see = (poses, objects = [], bed = BED) => seePeople(startPresence(false), poses, { aspect: 1, bed, objects, nowMs: 0 });
  assert.deepEqual([see([faint]).state, see([faint]).bedMaybeTaken], ['away', true]);
  assert.equal(see([unclear]).bedMaybeTaken, true);
  assert.equal(see([standingAt(0.5, 0.55)]).bedMaybeTaken, false);
  assert.equal(see([], [detected('person', { x: 0.6, y: 0.6, w: 0.2, h: 0.3 })]).bedMaybeTaken, true);
  assert.equal(see([], [detected('person', { x: 0.8, y: 0.1, w: 0.1, h: 0.2 })]).bedMaybeTaken, false);
  assert.equal(see([faint], [], null).bedMaybeTaken, false);
  // One frame a second for 46 minutes, counted the way the alarm counts an empty room.
  const quiet = (poses) => {
    let tracker = startPresence(false);
    let absence = { since: null, flipAt: null };
    for (let nowMs = 0; nowMs <= 46 * 60_000; nowMs += 1000) {
      const s = seePeople(tracker, poses, { aspect: 1, bed: BED, objects: [], nowMs });
      tracker = s.tracker;
      absence = trackAbsence(absence, s.state === 'away' && !s.bedMaybeTaken, nowMs);
    }
    return roomQuiet(absence, 46 * 60_000);
  };
  assert.deepEqual([quiet([faint]), quiet([])], [false, true]);
});

test('upright with the knees unseen inside the picture, their legs are hidden, by the chair only when a chair box covers them', () => {
  const kneesAndAnkles = [25, 26, 27, 28];
  const hide = (pose) => pose.map((p, i) => (kneesAndAnkles.includes(i) ? { ...p, visibility: 0.1 } : p));
  const { tracker, nowMs } = stood(standingAt(0.8, 0.45));
  const legs = (pose, objects = []) => {
    const s = seePeople(tracker, [pose], { aspect: 1, bed: BED, objects, nowMs: nowMs + FRAME_MS });
    return [s.state, s.legsHidden, s.blockedBy];
  };
  const behind = hide(standingAt(0.8, 0.45));
  const overLegs = { x: 0.7, y: 0.55, w: 0.2, h: 0.4 };
  // Read as sitting for one frame, they are still taken to be standing.
  assert.deepEqual(legs(behind), ['standing', true, null]);
  assert.deepEqual(legs(behind, [detected('chair', overLegs)]), ['standing', true, 'chair']);
  assert.deepEqual(legs(behind, [detected('person', overLegs)]), ['standing', true, null]);
  assert.deepEqual(legs(behind, [detected('chair', { x: 0.05, y: 0.6, w: 0.15, h: 0.3 })]), ['standing', true, null]);
  assert.deepEqual(legs(standingAt(0.8, 0.45), [detected('chair', overLegs)]), ['standing', false, null]);
  // Too close: the knees are past the bottom of the picture, out of view rather than hidden.
  assert.deepEqual(legs(hide(standingAt(0.8, 0.45, 3)), [detected('chair', overLegs)]), ['standing', false, null]);
  // Lying is not about legs, and a chair in front of the bed changes nothing there.
  const kneesUnder = lyingAt(0.55, 0.55).map((p, i) => (i === 25 || i === 26 ? { ...p, visibility: 0.45 } : p));
  const inBed = watch(startPresence(true), [[kneesUnder]], { objects: [detected('chair', { x: 0.4, y: 0.5, w: 0.3, h: 0.3 })] })[0];
  assert.deepEqual([inBed.state, inBed.legsHidden, inBed.blockedBy], ['lying', false, null]);
});

test('at the ring an empty chair standing for a frame does not free the bed, so they are still in it once they look like a body', () => {
  const sleeper = (look) => lyingAt(0.55, 0.55, 1, look);
  const frames = Array.from({ length: 60 }, (_, i) => [chair(i), sleeper(i < 40 ? FAINT : REAL)]);
  const seen = watch(startPresence(true), frames);
  // Once half the window looks like a body, and that has lasted; the chair stands again on the last frame.
  assert.ok(seen.slice(47 + HOLD).every((s) => s.state === 'lying'));
  assert.equal(seen.at(-1).tracker.bedOccupied, true);
});

test('at the ring someone asleep whom only the bed watcher finds is in bed', () => {
  const asleep = lyingAt(0.55, 0.55);
  const seen = watch(startPresence(true), repeat(30, []), { bedPoses: [asleep] });
  assert.ok(seen.every((s) => s.state === 'lying' && s.person === asleep));
  assert.equal(seen.at(-1).tracker.bedOccupied, true);
});

test('a bed watcher pose that does not look like a body is nobody, but the bed may be taken', () => {
  const seen = watch(startPresence(true), repeat(30, []), { bedPoses: [lyingAt(0.55, 0.55, 1, FAINT)] });
  assert.ok(seen.every((s) => s.state === 'away' && s.person === null && s.bedMaybeTaken));
});

test('the bed watcher is ignored standing, even in the bed, and out of the bed, even on the trail of the person followed', () => {
  const seen = watch(startPresence(true), repeat(30, []), { bedPoses: [standingAt(0.5, 0.55)] });
  assert.ok(seen.every((s) => s.state === 'away' && !s.bedMaybeTaken));
  const { tracker, nowMs } = stood(standingAt(0.85, 0.45));
  const sat = watch(tracker, repeat(HOLD + 1, []), { bedPoses: [sittingAt(0.85, 0.45)], fromMs: nowMs + FRAME_MS }).at(-1);
  assert.deepEqual([sat.state, sat.bedMaybeTaken], ['away', false]);
});

test('asked to lie down in setup, someone only the bed watcher finds passes', () => {
  const asleep = lyingAt(0.55, 0.55);
  const seen = watch({ ...startPresence(false), bedOccupied: true }, repeat(10, []), { bedPoses: [asleep] });
  assert.ok(seen.every((s) => lieVerdict(s, BED) === 'yes'));
});
