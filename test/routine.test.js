import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoutine, resumeRoutine, routineProgress, startRoutine, stepRoutine } from '../public/js/logic/routine.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { body, seededRng, SHOULDER_WIDTH, WIDE, widen } from './helpers/body.js';

const typeCount = (steps, type) => steps.filter((s) => s.type === type).length;
const standingObs = (person = body(), extra = {}) => ({ state: 'standing', person, objects: [], aspect: 1, ...extra });
const away = { state: 'away', person: null, objects: [], aspect: 1 };
const drinkingPerson = body({ 16: { x: 0.45, y: 0.19 } });
const cup = { label: 'cup', score: 0.8, box: { x: 0.48, y: 0.18, w: 0.04, h: 0.04 } };
const sip = standingObs(drinkingPerson, { objects: [cup] });
const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };

// Feeds the same observation every `every` ms from `from` through `to` inclusive.
function run(rs, obs, from, to, every = 100) {
  for (let t = from; t <= to; t += every) rs = stepRoutine(rs, obs, t);
  return rs;
}

// Starts at t=0 and sees one standing frame so the shoulder baseline is captured.
const begin = (steps) => stepRoutine(startRoutine(steps, 0), standingObs(), 0);

test('the morning routine is the drink, the bed and the washroom, with squats when they are on, and no moves', () => {
  for (let seed = 1; seed <= 20; seed++) {
    assert.deepEqual(buildRoutine(seededRng(seed)).map((s) => s.type).sort(), ['drink', 'makeBed', 'washroom']);
    assert.deepEqual(buildRoutine(seededRng(seed), { squats: true }).map((s) => s.type).sort(), ['drink', 'makeBed', 'squats', 'washroom']);
  }
});

test('same seed gives the same routine, different seeds give different orders', () => {
  assert.deepEqual(buildRoutine(seededRng(5)), buildRoutine(seededRng(5)));
  const orders = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(buildRoutine(seededRng(i)))));
  assert.ok(orders.size > 3);
});

test('each step takes its own baseline, so moving nearer or farther between steps does not skew it', () => {
  const far = body({ 11: { x: 0.535 }, 12: { x: 0.465 } });
  const near = body({ 11: { x: 0.575 }, 12: { x: 0.425 } });
  let rs = begin([{ type: 'drink' }, { type: 'makeBed' }]);
  rs = run(rs, sip, 100, 3000);
  assert.equal(rs.index, 1);
  assert.equal(rs.baseline, null);
  rs = stepRoutine(rs, standingObs(far), 3100);
  assert.ok(Math.abs(rs.baseline - 0.07) < 1e-9);
  // A step that starts while they are still turned or far away widens to their facing-on width once they show it.
  rs = stepRoutine(rs, standingObs(near), 3200);
  assert.ok(Math.abs(rs.baseline - 0.15) < 1e-9);
});

test('the baseline comes from the first standing frame and survives later frames', () => {
  const rs = begin([{ type: 'makeBed' }]);
  assert.ok(Math.abs(rs.baseline - SHOULDER_WIDTH) < 1e-9);
  const later = stepRoutine(rs, standingObs(body({ 11: { x: 0.535 }, 12: { x: 0.465 } })), 100);
  assert.equal(later.baseline, rs.baseline);
});

test('lying mid-routine restarts at the first step', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, sip, 100, 3000);
  assert.equal(rs.index, 1);
  assert.equal(rs.restarts, 0);
  rs = run(rs, lying, 3100, 6100);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
  assert.equal(rs.heldMs, 0);
  assert.equal(rs.stepStartedMs, 6100);
});

test('bending over the bed for 2 s is no restart; lying there for 3 s is', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, sip, 100, 3000);
  rs = run(rs, lying, 3100, 5000);
  rs = stepRoutine(rs, standingObs(), 5100);
  assert.equal(rs.restarts, 0);
  assert.equal(rs.index, 1);
  rs = run(rs, lying, 5200, 8100);
  assert.equal(rs.restarts, 0);
  rs = stepRoutine(rs, lying, 8200);
  assert.equal(rs.restarts, 1);
  assert.equal(rs.index, 0);
});

test('a detector dropout while they lie in bed does not count as getting up', () => {
  let rs = begin([{ type: 'drink' }]);
  rs = run(rs, lying, 100, 3100);
  rs = stepRoutine(rs, away, 3200);
  rs = stepRoutine(rs, { ...standingObs(), state: 'sitting' }, 3300);
  rs = run(rs, lying, 3400, 4000);
  assert.equal(rs.restarts, 1);
});

test('staying in bed counts one restart; each new lie-down counts another', () => {
  let rs = begin([{ type: 'drink' }]);
  rs = run(rs, lying, 100, 6000);
  assert.equal(rs.restarts, 1);
  rs = run(rs, standingObs(), 6100, 6500);
  rs = run(rs, lying, 6600, 9600);
  assert.equal(rs.restarts, 2);
});

test('drinking counts cumulatively to 3000 ms while standing', () => {
  let rs = begin([{ type: 'drink' }]);
  rs = run(rs, sip, 100, 1500);
  rs = run(rs, standingObs(), 1600, 3000);
  assert.equal(rs.done, false);
  assert.equal(rs.heldMs, 1500);
  rs = run(rs, sip, 3100, 4700);
  assert.equal(rs.done, true);
});

test('drinking while sitting does not count', () => {
  const obs = { ...standingObs(drinkingPerson, { objects: [cup] }), state: 'sitting' };
  assert.equal(run(begin([{ type: 'drink' }]), obs, 100, 5000).done, false);
});

test('frames that only hold them standing, without seeing them, count no drinking and do not take them for gone', () => {
  const unseen = { ...sip, person: null };
  let rs = run(begin([{ type: 'drink' }]), sip, 100, 1500);
  rs = run(rs, unseen, 1600, 5000);
  assert.deepEqual([rs.done, rs.heldMs, rs.awaySinceMs], [false, 1500, null]);
});

test('a long gap between frames cannot fill a hold', () => {
  const rs = stepRoutine(begin([{ type: 'drink' }]), standingObs(drinkingPerson, { objects: [cup] }), 10000);
  assert.equal(rs.done, false);
});

const sitting = { ...standingObs(), state: 'sitting' };
const notMade = standingObs(body(), { bedMade: false });

test('washroom needs 180 s away, then standing', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = stepRoutine(rs, away, 100000);
  rs = stepRoutine(rs, standingObs(), 182000);
  assert.equal(rs.done, false);
  rs = stepRoutine(rs, standingObs(), 184000);
  assert.equal(rs.done, true);
});

test('away 179 s then back does not pass the washroom step', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = stepRoutine(rs, standingObs(), 180000);
  rs = run(rs, standingObs(), 182000, 200000, 1000);
  assert.equal(rs.done, false);
});

test('returning to sit after 180 s away still passes once standing', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = run(rs, sitting, 182000, 184000, 2000);
  assert.equal(rs.done, false);
  rs = stepRoutine(rs, standingObs(), 184100);
  assert.equal(rs.done, true);
});

test('a one-frame away flicker after returning does not erase the absence', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = run(rs, sitting, 182000, 184000, 2000);
  rs = stepRoutine(rs, away, 184100);
  rs = stepRoutine(rs, sitting, 184200);
  rs = stepRoutine(rs, standingObs(), 184300);
  assert.equal(rs.done, true);
});

test('a ghost detection during the absence does not split it', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = stepRoutine(rs, standingObs(), 100000);
  rs = run(rs, away, 100100, 150000, 1000);
  rs = stepRoutine(rs, standingObs(), 185000);
  assert.equal(rs.done, false);
  rs = stepRoutine(rs, standingObs(), 187000);
  assert.equal(rs.done, true);
});

test('a brief dropout is not an absence', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = stepRoutine(rs, away, 1000);
  rs = run(rs, standingObs(), 1100, 300000, 1000);
  assert.equal(rs.done, false);
});

test('makeBed asks for a check only after leaving the desk and standing again', () => {
  let rs = begin([{ type: 'makeBed' }]);
  rs = stepRoutine(rs, standingObs(), 100);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, away, 200, 2200, 2000);
  assert.equal(rs.wantsBedCheck, false);
  rs = stepRoutine(rs, standingObs(), 5000);
  assert.equal(rs.wantsBedCheck, true);
  assert.equal(rs.done, false);
});

test('turning around either way counts as leaving for the bed check', () => {
  for (const noseX of [0.53, 0.47]) {
    let rs = begin([{ type: 'makeBed' }]);
    rs = stepRoutine(rs, standingObs(body({ 11: { x: 0.51 }, 12: { x: 0.49 }, 0: { x: noseX } })), 100);
    assert.equal(rs.wantsBedCheck, false);
    rs = stepRoutine(rs, standingObs(), 200);
    assert.equal(rs.wantsBedCheck, true, String(noseX));
  }
});

test('stepping back, shoulders narrower with the nose still between them, is no turn, and neither is a wide picture', () => {
  let rs = begin([{ type: 'makeBed' }]);
  rs = stepRoutine(rs, standingObs(body({ 11: { x: 0.51 }, 12: { x: 0.49 } })), 100);
  rs = stepRoutine(rs, standingObs(), 200);
  assert.equal(rs.wantsBedCheck, false);
  rs = stepRoutine(rs, standingObs(widen(body()), { aspect: WIDE }), 300);
  assert.equal(rs.wantsBedCheck, false);
});

test('makeBed passes only on bedMade true after the check was requested', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'washroom' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: true }), 5000);
  assert.equal(rs.index, 0);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: false }), 5100);
  assert.equal(rs.index, 0);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, away, 5200, 7200, 2000);
  rs = stepRoutine(rs, standingObs(), 9000);
  assert.equal(rs.wantsBedCheck, true);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: true }), 9100);
  assert.equal(rs.index, 1);
  assert.equal(rs.wantsBedCheck, false);
});

test('after a no the bed is not checked again until they have been back to it, so standing still never adds up to the skip', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(), 5000);
  rs = stepRoutine(rs, notMade, 10_000);
  rs = run(rs, standingObs(), 11_000, 200_000, 1000);
  assert.equal(rs.wantsBedCheck, false);
  assert.equal(rs.bedNos, 1);
  rs = run(rs, away, 201_000, 203_000, 2000);
  rs = stepRoutine(rs, standingObs(), 204_000);
  assert.equal(rs.wantsBedCheck, true);
});

test('after a no, turning on the spot is not going back to the bed', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(), 5000);
  rs = stepRoutine(rs, notMade, 10_000);
  rs = stepRoutine(rs, standingObs(body({ 11: { x: 0.51 }, 12: { x: 0.49 }, 0: { x: 0.53 } })), 11_000);
  rs = stepRoutine(rs, standingObs(), 12_000);
  assert.equal(rs.wantsBedCheck, false);
});

test('an away spell before the washroom step does not count toward it', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'washroom' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(), 300000);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: true }), 300100);
  assert.equal(rs.index, 1);
  rs = stepRoutine(rs, standingObs(), 300200);
  assert.equal(rs.done, false);
});

test('a finished routine stays finished', () => {
  const rs = startRoutine([], 0);
  assert.equal(rs.done, true);
  assert.equal(stepRoutine(rs, standingObs(), 100), rs);
});

test('a bed check that cannot run lets the step go and notes it', () => {
  let rs = begin([{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }]);
  rs = run(rs, sip, 100, 3000);
  rs = run(rs, away, 3100, 5100, 2000);
  rs = stepRoutine(rs, standingObs(), 8000);
  assert.equal(rs.wantsBedCheck, true);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: null }), 8100);
  assert.equal(rs.index, 2);
  assert.deepEqual(rs.steps, [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }]);
  assert.deepEqual(rs.skipped, ['makeBed']);
  assert.equal(rs.wantsBedCheck, false);
  assert.equal(rs.stepStartedMs, 8100);
});

test('a failed bed check that comes in after lying down restarted the bed step does not let the fresh step go', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(), 5000);
  assert.equal(rs.wantsBedCheck, true);
  rs = run(rs, lying, 5100, 8100);
  assert.equal(rs.restarts, 1);
  rs = stepRoutine(rs, standingObs(), 8200);
  rs = stepRoutine(rs, standingObs(body(), { bedMade: null }), 8300);
  assert.deepEqual([rs.index, rs.skipped, rs.wantsBedCheck], [0, [], false]);
});

const shifted = (dx, dy = 0) => body().map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
// Their hips sit at (0.5, 0.5) in the fixture.
const BED = boxPolygon({ x: 0.3, y: 0.4, w: 0.4, h: 0.3 });
const lyingAt = (dx, bed) => ({ state: 'lying', person: shifted(dx), objects: [], aspect: 1, bed });

test('with a bed outline, lying restarts the routine only when their hips are in the bed', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, sip, 100, 3000);
  rs = run(rs, lyingAt(0.35, BED), 3100, 4400);
  assert.equal(rs.index, 1);
  assert.equal(rs.restarts, 0);
  rs = run(rs, lyingAt(0.25, BED), 4500, 7500);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
});

test('lying outside the bed is no restart, but it is no standing either', () => {
  const rs = run(begin([{ type: 'drink' }]), sip, 100, 1000);
  const after = stepRoutine(rs, { ...sip, state: 'lying', bed: boxPolygon({ x: 0.75, y: 0.3, w: 0.2, h: 0.4 }) }, 1100);
  assert.equal(after.heldMs, rs.heldMs);
  assert.equal(after.restarts, 0);
});

test('without a bed outline, lying anywhere restarts as before', () => {
  const rs = run(begin([{ type: 'drink' }]), lyingAt(0.35, null), 100, 3100);
  assert.equal(rs.restarts, 1);
});

test('a bed seen in perspective counts lying on the bed itself, not in the empty corner beside it', () => {
  const slanted = [{ x: 0.1, y: 0.4 }, { x: 0.4, y: 0.4 }, { x: 0.9, y: 0.8 }, { x: 0.6, y: 0.8 }];
  assert.equal(run(begin([{ type: 'drink' }]), lyingAt(0.25, slanted), 100, 3100).restarts, 0);
  assert.equal(run(begin([{ type: 'drink' }]), lyingAt(-0.15, slanted), 100, 3100).restarts, 1);
});

// The washroom is the door on the right of the camera's own picture, the balcony the one on the left.
const DOOR = boxPolygon({ x: 0.8, y: 0.2, w: 0.1, h: 0.5 });
const AT_DOOR = 0.35;
const AT_BALCONY = -0.4;
const roomObs = (obs) => ({ ...obs, door: DOOR });
const standingAt = (dx) => roomObs(standingObs(shifted(dx)));

// Seen at `from`, gone for 181 s, then back at `to` for long enough to count.
function trip(rs, from, to, t0 = 500) {
  rs = stepRoutine(rs, standingAt(from), t0);
  rs = run(rs, roomObs(away), t0 + 500, t0 + 2500, 2000);
  rs = stepRoutine(rs, standingAt(to), t0 + 181_500);
  return stepRoutine(rs, standingAt(to), t0 + 183_500);
}

test('with a washroom door known, leaving and coming back through it passes the step', () => {
  const rs = trip(begin([{ type: 'washroom' }]), AT_DOOR, AT_DOOR);
  assert.equal(rs.done, true);
  assert.equal(rs.trip.through, true);
  assert.ok(Math.abs(rs.trip.exit.x - 0.85) < 1e-9 && Math.abs(rs.trip.back.x - 0.85) < 1e-9);
});

test('leaving or coming back through the balcony does not count, and the step keeps waiting', () => {
  for (const [from, to] of [[AT_BALCONY, AT_BALCONY], [AT_DOOR, AT_BALCONY], [AT_BALCONY, AT_DOOR]]) {
    let rs = trip(begin([{ type: 'washroom' }]), from, to);
    rs = run(rs, standingAt(to), 185_000, 200_000, 1000);
    assert.equal(rs.done, false, `${from} ${to}`);
    assert.equal(rs.trip.through, false);
    rs = trip(rs, AT_DOOR, AT_DOOR, 201_000);
    assert.equal(rs.done, true, `${from} ${to} then the washroom`);
  }
});

test('a short spell away is no trip at all', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = stepRoutine(rs, standingAt(AT_DOOR), 500);
  rs = run(rs, roomObs(away), 1000, 3000, 2000);
  rs = run(rs, standingAt(AT_DOOR), 60_000, 63_000, 1000);
  assert.equal(rs.trip, null);
});

test('without a known washroom door, away time alone passes the step, through any door', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = stepRoutine(rs, standingObs(shifted(AT_BALCONY)), 500);
  rs = run(rs, away, 1000, 3000, 2000);
  rs = stepRoutine(rs, standingObs(shifted(AT_BALCONY)), 182_000);
  rs = stepRoutine(rs, standingObs(shifted(AT_BALCONY)), 184_000);
  assert.equal(rs.done, true);
  assert.equal(rs.trip.through, true);
});

test('after two long trips through another door, the next long one counts on time away alone, and each is noted', () => {
  let rs = begin([{ type: 'washroom' }]);
  const trips = [];
  for (const t0 of [500, 200_000]) {
    rs = trip(rs, AT_BALCONY, AT_BALCONY, t0);
    trips.push(rs.trip);
    assert.equal(rs.done, false);
  }
  assert.equal(rs.doorMisses, 2);
  rs = trip(rs, AT_BALCONY, AT_BALCONY, 400_000);
  assert.equal(rs.done, true);
  trips.push(rs.trip);
  assert.equal(new Set(trips).size, 3);
  assert.ok(trips.every((t) => t.through === false && t.exit && t.back));
});

test('a short spell away is not one of the misses that let them through', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = trip(rs, AT_BALCONY, AT_BALCONY, 500);
  rs = stepRoutine(rs, standingAt(AT_BALCONY), 190_000);
  rs = run(rs, roomObs(away), 190_500, 192_500, 2000);
  rs = run(rs, standingAt(AT_BALCONY), 250_000, 253_000, 1000);
  assert.equal(rs.doorMisses, 1);
  rs = trip(rs, AT_BALCONY, AT_BALCONY, 260_000);
  assert.equal(rs.done, false);
});

test('a spot past the edge of the picture is kept on its edge', () => {
  const rs = trip(begin([{ type: 'washroom' }]), 0.52, 0.52);
  assert.ok(rs.trip.exit.x <= 1 && rs.trip.back.x <= 1);
});


// Back to the bed and to the desk again, then a no.
function noAfterTrip(rs, t) {
  rs = run(rs, away, t - 4000, t - 2000, 2000);
  rs = stepRoutine(rs, standingObs(), t - 100);
  assert.equal(rs.wantsBedCheck, true);
  return stepRoutine(rs, notMade, t);
}

test('a bed check that keeps saying no, four times over two minutes, lets the step go and says so', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  for (const t of [10_000, 50_000, 90_000, 129_000]) rs = noAfterTrip(rs, t);
  assert.equal(rs.index, 0);
  rs = noAfterTrip(rs, 131_000);
  assert.equal(rs.index, 1);
  assert.deepEqual(rs.steps, [{ type: 'makeBed' }, { type: 'drink' }]);
  assert.deepEqual(rs.skipped, ['makeBed']);
});

test('three no answers over minutes keep the bed step', () => {
  let rs = begin([{ type: 'makeBed' }]);
  rs = run(rs, away, 100, 2100, 2000);
  for (const t of [10_000, 200_000, 400_000]) rs = stepRoutine(rs, notMade, t);
  assert.equal(rs.steps[0].type, 'makeBed');
  assert.deepEqual(rs.skipped, []);
});

test('two minutes standing with no cup seen lets the drink go and notes it', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, standingObs(), 1000, 119_000, 1000);
  assert.equal(rs.index, 0);
  rs = stepRoutine(rs, standingObs(), 120_000);
  assert.equal(rs.index, 1);
  assert.deepEqual(rs.skipped, ['drink']);
});

test('only standing time counts toward letting the drink go, and a sip starts it over', () => {
  let rs = begin([{ type: 'drink' }]);
  rs = run(rs, sitting, 1000, 300_000, 1000);
  rs = run(rs, standingObs(), 301_000, 400_000, 1000);
  rs = stepRoutine(rs, standingObs(drinkingPerson, { objects: [cup] }), 401_000);
  rs = run(rs, standingObs(), 402_000, 520_000, 1000);
  assert.equal(rs.steps[0].type, 'drink');
  assert.deepEqual(rs.skipped, []);
});

test('a cup seen now and then but never long enough gives way after ten minutes in view', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  for (let t = 1000; t < 600_000; t += 1000) {
    rs = stepRoutine(rs, standingObs(), t);
    if (t % 60_000 === 0) rs = stepRoutine(rs, sip, t + 100);
  }
  assert.equal(rs.index, 0);
  rs = run(rs, standingObs(), 600_000, 601_000, 1000);
  assert.equal(rs.index, 1);
  assert.deepEqual(rs.skipped, ['drink']);
});

test('a bed step never asked about gives way after ten minutes in view, and time away does not count', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, standingObs(), 1000, 300_000, 1000);
  rs = run(rs, away, 301_000, 900_000, 1000);
  rs = run(rs, sitting, 901_000, 1_199_000, 1000);
  assert.equal(rs.index, 0);
  rs = run(rs, sitting, 1_200_000, 1_202_000, 1000);
  assert.equal(rs.index, 1);
  assert.deepEqual(rs.skipped, ['makeBed']);
});

test('a washroom step with no long trip gives way after ten minutes in view', () => {
  let rs = begin([{ type: 'washroom' }, { type: 'drink' }]);
  rs = run(rs, standingObs(), 1000, 601_000, 1000);
  assert.equal(rs.index, 1);
  assert.equal(rs.done, false);
  assert.deepEqual(rs.skipped, ['washroom']);
});

test('a washroom step with a long trip through another door is accepted on time after ten minutes in view', () => {
  let rs = trip(begin([{ type: 'washroom' }, { type: 'drink' }]), AT_BALCONY, AT_BALCONY);
  assert.equal(rs.index, 0);
  rs = run(rs, roomObs(sitting), 184_000, 800_000, 1000);
  assert.equal(rs.index, 1);
  assert.deepEqual(rs.steps[0], { type: 'washroom' });
  assert.deepEqual(rs.skipped, ['washroom']);
});

test('a routine that starts while they already lie in bed counts that time toward the restart', () => {
  const steps = [{ type: 'drink' }];
  assert.equal(stepRoutine(startRoutine(steps, 5000, 2000), lying, 5000).restarts, 1);
  assert.equal(stepRoutine(startRoutine(steps, 5000, 2500), lying, 5000).restarts, 0);
});

// A bed off to the user's right: their hips are clear of it at the desk and inside it once they walk over.
const SIDE_BED = boxPolygon({ x: 0.75, y: 0.3, w: 0.2, h: 0.4 });
const atDesk = (extra = {}) => standingObs(body(), { bed: SIDE_BED, ...extra });
const atTheBed = standingObs(shifted(0.35), { bed: SIDE_BED });
// To the first bed check, then a no.
function judgedNotMade(obs) {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, obs(), 5000);
  assert.equal(rs.wantsBedCheck, true);
  return stepRoutine(rs, obs({ bedMade: false }), 10_000);
}

test('after a no, standing at the bed and coming back clear of it asks again, without leaving the picture', () => {
  let rs = judgedNotMade(atDesk);
  rs = run(rs, atDesk(), 11_000, 30_000, 1000);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, atTheBed, 31_000, 40_000, 1000);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, atDesk(), 41_000, 42_000, 1000);
  assert.equal(rs.wantsBedCheck, true);
});

test('where the desk spot lies inside the bed outline, standing there is no visit, and leaving the picture still asks again', () => {
  const overlap = (extra = {}) => standingObs(body(), { bed: BED, ...extra });
  let rs = judgedNotMade(overlap);
  rs = run(rs, overlap(), 11_000, 30_000, 1000);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, { ...away, bed: BED }, 31_000, 33_000, 2000);
  rs = stepRoutine(rs, overlap(), 35_000);
  assert.equal(rs.wantsBedCheck, true);
});

const PROGRESS = {
  steps: [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }, { type: 'squats', target: 10 }],
  index: 2,
  letGo: [],
  upAt: '2026-12-04T07:31:00.000Z',
  tasks: [{ type: 'drink', ms: 9000 }, { type: 'makeBed', ms: 20000 }],
  thoughtUsed: true,
  awaySince: null,
  exitAt: null,
};
const WALL = Date.parse('2026-12-04T07:40:00Z');

test('a step let go is kept apart from the tasks done, carried on by a reopened page, and forgotten on a restart', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, standingObs(), 1000, 120_000, 1000);
  assert.deepEqual([rs.index, rs.letGo, rs.skipped], [1, [0], ['drink']]);
  const progress = routineProgress(rs, { upAt: null, tasks: [], thoughtUsed: false }, 120_000, WALL);
  assert.deepEqual([progress.index, progress.letGo, progress.tasks], [1, [0], []]);
  assert.deepEqual(resumeRoutine(progress, 0, WALL, null).letGo, [0]);
  const restarted = run(rs, lying, 120_100, 123_100);
  assert.deepEqual([restarted.index, restarted.letGo, restarted.skipped], [0, [], ['drink']]);
});

test('a reopened page carries on from the step it had reached, and that step starts over', () => {
  const rs = resumeRoutine(PROGRESS, 5000, WALL, null);
  assert.deepEqual(rs, { ...startRoutine(PROGRESS.steps, 5000), index: 2 });
  assert.equal(rs.done, false);
  assert.equal(rs.heldMs, 0);
});

test('any routine the page builds, squats and all, can be carried on', () => {
  for (const steps of [buildRoutine(seededRng(1)), buildRoutine(seededRng(1), { squats: true })]) {
    assert.ok(resumeRoutine({ ...PROGRESS, steps, index: 0, tasks: [] }, 0, WALL, null));
  }
});

test('progress that had reached the end of the steps resumes as done', () => {
  const tasks = PROGRESS.steps.map(({ type }) => ({ type, ms: 9000 }));
  assert.equal(resumeRoutine({ ...PROGRESS, index: PROGRESS.steps.length, tasks }, 0, WALL, null).done, true);
});

test("a washroom trip under way keeps its start, moved onto the new page's clock, and where they left from", () => {
  const exitAt = { x: 0.85, y: 0.5 };
  const awaySince = WALL - 60_000;
  const rs = resumeRoutine({ ...PROGRESS, awaySince, exitAt }, 5000, WALL, null);
  assert.equal(rs.awaySinceMs, 5000 - (WALL - awaySince));
  assert.deepEqual(rs.exitAt, exitAt);
  assert.equal(rs.leftDesk, true);
});

// Besides a wrong shape, anything the pass would refuse: a page that carried it on could never end the alarm.
test('progress a reopened page cannot use means a fresh start', () => {
  const unusable = [
    undefined,
    'x',
    {},
    { steps: 'x' },
    { steps: [], index: 0 },
    { ...PROGRESS, index: -1 },
    { ...PROGRESS, index: 1.5 },
    { ...PROGRESS, index: PROGRESS.steps.length + 1 },
    { ...PROGRESS, awaySince: WALL, exitAt: null },
    { ...PROGRESS, steps: [{ type: 'nap' }] },
    { ...PROGRESS, steps: [{ type: 'squats' }] },
    { ...PROGRESS, steps: [...PROGRESS.steps, ...PROGRESS.steps] },
    { ...PROGRESS, tasks: 'x' },
    { ...PROGRESS, tasks: [PROGRESS.tasks[0]] },
    { ...PROGRESS, tasks: [PROGRESS.tasks[0], { type: 'makeBed', ms: -1 }] },
    { ...PROGRESS, letGo: undefined },
    { ...PROGRESS, letGo: [1] },
    { ...PROGRESS, tasks: [PROGRESS.tasks[0]], letGo: [2] },
    { ...PROGRESS, tasks: [], letGo: [1, 1] },
    { ...PROGRESS, upAt: 'soon' },
    { ...PROGRESS, thoughtUsed: 'yes' },
  ];
  for (const progress of unusable) assert.equal(resumeRoutine(progress, 0, WALL, null), null, JSON.stringify(progress));
});

test('progress saved while the routine still had moves means a fresh start, not a crash', () => {
  const old = {
    ...PROGRESS,
    steps: [{ type: 'prompt', id: 'armsOut' }, { type: 'drink' }, { type: 'prompt', id: 'turnLeft' }, { type: 'makeBed' }],
    index: 1,
    tasks: [{ type: 'prompt', ms: 4000 }],
  };
  assert.equal(resumeRoutine(old, 0, WALL, null), null);
  assert.equal(resumeRoutine({ ...old, index: 0, tasks: [] }, 0, WALL, null), null);
});

test('lying back in bed restarts a resumed routine from the first step', () => {
  const rs = stepRoutine(resumeRoutine(PROGRESS, 5000, WALL, 2000), lying, 5000);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
});

const morningSoFar = { steps: PROGRESS.steps, upAt: null, tasks: [], thoughtUsed: false, resume: null };

test('before the routine starts, progress gives its steps from the first one', () => {
  assert.deepEqual(routineProgress(null, morningSoFar, 5000, WALL), { steps: PROGRESS.steps, index: 0, letGo: [], upAt: null, tasks: [], thoughtUsed: false, awaySince: null, exitAt: null });
});

test('a reopened page gives the progress it carries on from until its routine is under way again', () => {
  const trip = { ...PROGRESS, awaySince: WALL - 60_000, exitAt: { x: 0.85, y: 0.5 } };
  assert.deepEqual(routineProgress(null, { ...trip, resume: trip }, 5000, WALL + 9000), trip);
});

test('a washroom trip under way is given on the wall clock, resumes as the same span, and then counts through the door', () => {
  let rs = begin([{ type: 'washroom' }, { type: 'drink' }]);
  rs = stepRoutine(rs, standingAt(AT_DOOR), 500);
  rs = run(rs, roomObs(away), 1000, 3000, 2000);
  const progress = routineProgress(rs, morningSoFar, 63_000, WALL);
  assert.equal(progress.awaySince, WALL - 62_000);
  assert.deepEqual(progress.exitAt, rs.exitAt);
  // Clocks a beat apart that disagree by a fraction of a millisecond give the same start, so nothing new is saved.
  assert.deepEqual(routineProgress(rs, morningSoFar, 65_000.9, WALL + 2001), progress);
  let resumed = resumeRoutine(progress, 4000, WALL + 10_000, null);
  assert.equal(4000 - resumed.awaySinceMs, 63_000 - rs.awaySinceMs + 10_000);
  resumed = run(resumed, roomObs(away), 4000, 112_000, 2000);
  resumed = run(resumed, standingAt(AT_DOOR), 113_000, 116_000, 1000);
  assert.equal(resumed.index, 1);
});

test('a washroom trip with no spot it left from is left out, so the rest still carries on', () => {
  const rs = run(begin([{ type: 'washroom' }, { type: 'drink' }]), roomObs(away), 1000, 3000, 2000);
  const progress = routineProgress({ ...rs, exitAt: null }, morningSoFar, 63_000, WALL);
  assert.equal(progress.awaySince, null);
  assert.ok(resumeRoutine(progress, 0, WALL, null));
});
