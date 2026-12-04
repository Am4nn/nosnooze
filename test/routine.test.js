import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoutine, resumeRoutine, routineProgress, startRoutine, stepRoutine, swapForStretch } from '../public/js/logic/routine.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { PROMPTS } from '../public/js/logic/gestures.js';
import { body, seededRng, SHOULDER_WIDTH } from './helpers/body.js';

const typeCount = (steps, type) => steps.filter((s) => s.type === type).length;
const promptIds = (steps) => steps.filter((s) => s.type === 'prompt').map((s) => s.id);
const standingObs = (person = body(), extra = {}) => ({ state: 'standing', person, objects: [], aspect: 1, ...extra });
const away = { state: 'away', person: null, objects: [], aspect: 1 };
const onHips = body({ 13: { x: 0.65, y: 0.38 }, 14: { x: 0.35, y: 0.38 }, 15: { x: 0.56, y: 0.49 }, 16: { x: 0.44, y: 0.49 } });
const drinkingPerson = body({ 16: { x: 0.45, y: 0.19 } });
const cup = { label: 'cup', score: 0.8, box: { x: 0.48, y: 0.18, w: 0.04, h: 0.04 } };

// Feeds the same observation every `every` ms from `from` through `to` inclusive.
function run(rs, obs, from, to, every = 100, rng) {
  for (let t = from; t <= to; t += every) rs = stepRoutine(rs, obs, t, rng);
  return rs;
}

// Starts at t=0 and sees one standing frame so the shoulder baseline is captured.
const begin = (steps) => stepRoutine(startRoutine(steps, 0), standingObs(), 0);

test('morning routine holds 3 distinct stretches, drink, makeBed, washroom', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const steps = buildRoutine('morning', seededRng(seed));
    assert.equal(steps.length, 6);
    assert.equal(promptIds(steps).length, 3);
    assert.equal(new Set(promptIds(steps)).size, 3);
    assert.ok(promptIds(steps).every((id) => PROMPTS.some((p) => p.id === id)));
    for (const type of ['drink', 'makeBed', 'washroom']) assert.equal(typeCount(steps, type), 1);
  }
});

test('an early check-in runs the full morning routine', () => {
  assert.deepEqual(buildRoutine('early', seededRng(7)), buildRoutine('morning', seededRng(7)));
});

test('recheck is two distinct stretches', () => {
  const steps = buildRoutine('recheck', seededRng(3));
  assert.equal(steps.length, 2);
  assert.equal(new Set(promptIds(steps)).size, 2);
});

test('same seed gives the same routine, different seeds give different orders', () => {
  assert.deepEqual(buildRoutine('morning', seededRng(5)), buildRoutine('morning', seededRng(5)));
  const orders = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(buildRoutine('morning', seededRng(i)))));
  assert.ok(orders.size > 6);
});

test('a prompt held 1499 ms does not count, 1500 ms does', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, standingObs(onHips), 100, 1400);
  rs = stepRoutine(rs, standingObs(onHips), 1499);
  assert.equal(rs.done, false);
  assert.equal(rs.index, 0);
  rs = stepRoutine(rs, standingObs(onHips), 1500);
  assert.equal(rs.done, true);
});

test('dropping the pose resets the hold', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, standingObs(onHips), 100, 1000);
  rs = stepRoutine(rs, standingObs(), 1100);
  rs = run(rs, standingObs(onHips), 1200, 2400);
  assert.equal(rs.done, false);
  rs = run(rs, standingObs(onHips), 2500, 2800);
  assert.equal(rs.done, true);
});

test('a prompt done while sitting does not count', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, { ...standingObs(onHips), state: 'sitting' }, 100, 5000);
  assert.equal(rs.done, false);
  assert.equal(rs.heldMs, 0);
});

test('each step takes its own baseline, so moving nearer or farther between steps does not skew it', () => {
  const far = body({ 11: { x: 0.535 }, 12: { x: 0.465 } });
  const near = body({ 11: { x: 0.575 }, 12: { x: 0.425 } });
  let rs = begin([{ type: 'prompt', id: 'stepBack' }, { type: 'prompt', id: 'armsOut' }]);
  rs = run(rs, standingObs(far), 100, 1500);
  assert.equal(rs.index, 1);
  assert.equal(rs.baseline, null);
  rs = stepRoutine(rs, standingObs(far), 1700);
  assert.ok(Math.abs(rs.baseline - 0.07) < 1e-9);
  // A step that starts while they are still turned or far away widens to their facing-on width once they show it.
  rs = stepRoutine(rs, standingObs(near), 1800);
  assert.ok(Math.abs(rs.baseline - 0.15) < 1e-9);
});

test('the baseline comes from the first standing frame and survives later frames', () => {
  const rs = begin([{ type: 'prompt', id: 'stepBack' }]);
  assert.ok(Math.abs(rs.baseline - SHOULDER_WIDTH) < 1e-9);
  const later = stepRoutine(rs, standingObs(body({ 11: { x: 0.535 }, 12: { x: 0.465 } })), 100);
  assert.equal(later.baseline, rs.baseline);
});

test('a stuck prompt swaps for an unused id at 20 s, not before', () => {
  const steps = [{ type: 'prompt', id: 'handsOnHips' }, { type: 'prompt', id: 'armsOut' }, { type: 'prompt', id: 'handsOnHead' }, { type: 'drink' }];
  let rs = begin(steps);
  rs = stepRoutine(rs, standingObs(), 19999);
  assert.equal(rs.steps[0].id, 'handsOnHips');
  rs = stepRoutine(rs, standingObs(), 20000, () => 0);
  assert.notEqual(rs.steps[0].id, 'handsOnHips');
  assert.ok(!['armsOut', 'handsOnHead'].includes(rs.steps[0].id));
  assert.equal(rs.stepStartedMs, 20000);
  assert.equal(rs.heldMs, 0);
  assert.equal(rs.steps.length, 4);
});

test('the swap picks a random unused id from the injected rng', () => {
  const steps = PROMPTS.slice(0, 3).map((p) => ({ type: 'prompt', id: p.id }));
  const swapped = (r) => stepRoutine(begin(steps), standingObs(), 20000, () => r).steps[0].id;
  assert.equal(swapped(0), 'turnLeft');
  assert.equal(swapped(0.99), 'stepBack');
});

test('repeated swaps keep the prompts in a routine distinct', () => {
  let rs = begin(PROMPTS.slice(0, 3).map((p) => ({ type: 'prompt', id: p.id })));
  for (let i = 1; i <= 6; i++) rs = stepRoutine(rs, standingObs(), i * 20000, seededRng(i));
  assert.equal(new Set(promptIds(rs.steps)).size, 3);
});

test('lying mid-routine restarts at the first step', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }, { type: 'prompt', id: 'armsOut' }]);
  rs = run(rs, standingObs(onHips), 100, 1600);
  assert.equal(rs.index, 1);
  assert.equal(rs.restarts, 0);
  rs = run(rs, { state: 'lying', person: body(), objects: [], aspect: 1 }, 1700, 4700);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
  assert.equal(rs.heldMs, 0);
  assert.equal(rs.stepStartedMs, 4700);
});

test('bending over the bed for 2 s is no restart; lying there for 3 s is', () => {
  const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }, { type: 'prompt', id: 'armsOut' }]);
  rs = run(rs, standingObs(onHips), 100, 1600);
  rs = run(rs, lying, 1700, 3600);
  rs = stepRoutine(rs, standingObs(), 3700);
  assert.equal(rs.restarts, 0);
  assert.equal(rs.index, 1);
  rs = run(rs, lying, 3800, 6700);
  assert.equal(rs.restarts, 0);
  rs = stepRoutine(rs, lying, 6800);
  assert.equal(rs.restarts, 1);
  assert.equal(rs.index, 0);
});

test('a detector dropout while they lie in bed does not count as getting up', () => {
  const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, lying, 100, 3100);
  rs = stepRoutine(rs, away, 3200);
  rs = stepRoutine(rs, { ...standingObs(), state: 'sitting' }, 3300);
  rs = run(rs, lying, 3400, 4000);
  assert.equal(rs.restarts, 1);
});

test('staying in bed counts one restart; each new lie-down counts another', () => {
  const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, lying, 100, 6000);
  assert.equal(rs.restarts, 1);
  rs = run(rs, standingObs(), 6100, 6500);
  rs = run(rs, lying, 6600, 9600);
  assert.equal(rs.restarts, 2);
});

test('drinking counts cumulatively to 3000 ms while standing', () => {
  let rs = begin([{ type: 'drink' }]);
  const sip = standingObs(drinkingPerson, { objects: [cup] });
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

test('turning around counts as leaving for the bed check', () => {
  let rs = begin([{ type: 'makeBed' }]);
  rs = stepRoutine(rs, standingObs(body({ 11: { x: 0.51 }, 12: { x: 0.49 }, 0: { x: 0.53 } })), 100);
  assert.equal(rs.wantsBedCheck, false);
  rs = stepRoutine(rs, standingObs(), 200);
  assert.equal(rs.wantsBedCheck, true);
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
  rs = stepRoutine(rs, notMade, 10_000, () => 0);
  rs = run(rs, standingObs(), 11_000, 200_000, 1000, () => 0);
  assert.equal(rs.wantsBedCheck, false);
  assert.equal(rs.bedNos, 1);
  rs = run(rs, away, 201_000, 203_000, 2000, () => 0);
  rs = stepRoutine(rs, standingObs(), 204_000);
  assert.equal(rs.wantsBedCheck, true);
});

test('after a no, turning on the spot is not going back to the bed', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, away, 100, 2100, 2000);
  rs = stepRoutine(rs, standingObs(), 5000);
  rs = stepRoutine(rs, notMade, 10_000, () => 0);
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

test('a bed check that cannot run swaps the step for an unused stretch', () => {
  const steps = [{ type: 'prompt', id: 'handsOnHips' }, { type: 'makeBed' }, { type: 'drink' }];
  let rs = begin(steps);
  rs = run(rs, standingObs(onHips), 100, 1600);
  rs = run(rs, away, 1700, 3700, 2000);
  rs = stepRoutine(rs, standingObs(), 6000);
  assert.equal(rs.wantsBedCheck, true);
  const swapped = swapForStretch(rs, 6100, () => 0);
  assert.deepEqual(swapped.steps[1], { type: 'prompt', id: 'armsOut' });
  assert.deepEqual([swapped.steps[0], swapped.steps[2]], [steps[0], steps[2]]);
  assert.equal(swapped.index, 1);
  assert.equal(swapped.wantsBedCheck, false);
  assert.equal(swapped.stepStartedMs, 6100);
  assert.equal(swapped.heldMs, 0);
});

const shifted = (dx, dy = 0) => body().map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
// Their hips sit at (0.5, 0.5) in the fixture.
const BED = boxPolygon({ x: 0.3, y: 0.4, w: 0.4, h: 0.3 });
const lyingAt = (dx, bed) => ({ state: 'lying', person: shifted(dx), objects: [], aspect: 1, bed });

test('with a bed outline, lying restarts the routine only when their hips are in the bed', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }, { type: 'prompt', id: 'armsOut' }]);
  rs = run(rs, standingObs(onHips), 100, 1600);
  rs = run(rs, lyingAt(0.35, BED), 1700, 3000);
  assert.equal(rs.index, 1);
  assert.equal(rs.restarts, 0);
  rs = run(rs, lyingAt(0.25, BED), 3100, 6100);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
});

test('lying outside the bed is no restart, but it is no standing either', () => {
  let rs = begin([{ type: 'prompt', id: 'handsOnHips' }]);
  rs = run(rs, standingObs(onHips), 100, 1000);
  rs = stepRoutine(rs, lyingAt(0.35, BED), 1100);
  assert.equal(rs.heldMs, 0);
  assert.equal(rs.restarts, 0);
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
  rs = run(rs, away, t - 4000, t - 2000, 2000, () => 0);
  rs = stepRoutine(rs, standingObs(), t - 100, () => 0);
  assert.equal(rs.wantsBedCheck, true);
  return stepRoutine(rs, notMade, t, () => 0);
}

test('a bed check that keeps saying no, four times over two minutes, gives way to a stretch and says so', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  for (const t of [10_000, 50_000, 90_000, 129_000]) rs = noAfterTrip(rs, t);
  assert.equal(rs.steps[0].type, 'makeBed');
  rs = noAfterTrip(rs, 131_000);
  assert.deepEqual(rs.steps[0], { type: 'prompt', id: 'armsOut' });
  assert.equal(rs.index, 0);
  assert.deepEqual(rs.skipped, ['makeBed']);
});

test('three no answers over minutes keep the bed step', () => {
  let rs = begin([{ type: 'makeBed' }]);
  rs = run(rs, away, 100, 2100, 2000);
  for (const t of [10_000, 200_000, 400_000]) rs = stepRoutine(rs, notMade, t, () => 0);
  assert.equal(rs.steps[0].type, 'makeBed');
  assert.deepEqual(rs.skipped, []);
});

test('two minutes standing with no cup seen swaps the drink for a stretch and notes it', () => {
  let rs = begin([{ type: 'drink' }, { type: 'washroom' }]);
  rs = run(rs, standingObs(), 1000, 119_000, 1000, () => 0);
  assert.equal(rs.steps[0].type, 'drink');
  rs = stepRoutine(rs, standingObs(), 120_000, () => 0);
  assert.deepEqual(rs.steps[0], { type: 'prompt', id: 'armsOut' });
  assert.equal(rs.index, 0);
  assert.deepEqual(rs.skipped, ['drink']);
});

test('only standing time counts toward the drink swap, and a sip starts it over', () => {
  let rs = begin([{ type: 'drink' }]);
  rs = run(rs, sitting, 1000, 300_000, 1000);
  rs = run(rs, standingObs(), 301_000, 400_000, 1000);
  rs = stepRoutine(rs, standingObs(drinkingPerson, { objects: [cup] }), 401_000);
  rs = run(rs, standingObs(), 402_000, 520_000, 1000);
  assert.equal(rs.steps[0].type, 'drink');
  assert.deepEqual(rs.skipped, []);
});

test('a cup seen now and then but never long enough gives way after ten minutes in view', () => {
  let rs = begin([{ type: 'drink' }]);
  for (let t = 1000; t < 600_000; t += 1000) {
    rs = stepRoutine(rs, standingObs(), t, () => 0);
    if (t % 60_000 === 0) rs = stepRoutine(rs, standingObs(drinkingPerson, { objects: [cup] }), t + 100, () => 0);
  }
  assert.equal(rs.steps[0].type, 'drink');
  rs = run(rs, standingObs(), 600_000, 601_000, 1000, () => 0);
  assert.equal(rs.steps[0].type, 'prompt');
  assert.deepEqual(rs.skipped, ['drink']);
});

test('a bed step never asked about swaps for a stretch after ten minutes in view, and time away does not count', () => {
  let rs = begin([{ type: 'makeBed' }, { type: 'drink' }]);
  rs = run(rs, standingObs(), 1000, 300_000, 1000, () => 0);
  rs = run(rs, away, 301_000, 900_000, 1000, () => 0);
  rs = run(rs, sitting, 901_000, 1_199_000, 1000, () => 0);
  assert.equal(rs.steps[0].type, 'makeBed');
  rs = run(rs, sitting, 1_200_000, 1_202_000, 1000, () => 0);
  assert.equal(rs.steps[0].type, 'prompt');
  assert.equal(rs.index, 0);
  assert.deepEqual(rs.skipped, ['makeBed']);
});

test('a washroom step with no long trip swaps for a stretch after ten minutes in view', () => {
  let rs = begin([{ type: 'washroom' }]);
  rs = run(rs, standingObs(), 1000, 601_000, 1000, () => 0);
  assert.equal(rs.steps[0].type, 'prompt');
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

test('with every move already in the routine, a stuck one still swaps for a different move', () => {
  const steps = PROMPTS.map((p) => ({ type: 'prompt', id: p.id }));
  const rs = stepRoutine(begin(steps), standingObs(), 20_000, () => 0);
  assert.notEqual(rs.steps[0].id, steps[0].id);
  assert.equal(rs.steps.length, PROMPTS.length);
});

test('a routine that starts while they already lie in bed counts that time toward the restart', () => {
  const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };
  const steps = [{ type: 'prompt', id: 'handsOnHips' }];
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
  return stepRoutine(rs, obs({ bedMade: false }), 10_000, () => 0);
}

test('after a no, standing at the bed and coming back clear of it asks again, without leaving the picture', () => {
  let rs = judgedNotMade(atDesk);
  rs = run(rs, atDesk(), 11_000, 30_000, 1000, () => 0);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, atTheBed, 31_000, 40_000, 1000, () => 0);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, atDesk(), 41_000, 42_000, 1000, () => 0);
  assert.equal(rs.wantsBedCheck, true);
});

test('where the desk spot lies inside the bed outline, standing there is no visit, and leaving the picture still asks again', () => {
  const overlap = (extra = {}) => standingObs(body(), { bed: BED, ...extra });
  let rs = judgedNotMade(overlap);
  rs = run(rs, overlap(), 11_000, 30_000, 1000, () => 0);
  assert.equal(rs.wantsBedCheck, false);
  rs = run(rs, { ...away, bed: BED }, 31_000, 33_000, 2000, () => 0);
  rs = stepRoutine(rs, overlap(), 35_000, () => 0);
  assert.equal(rs.wantsBedCheck, true);
});

const PROGRESS = {
  steps: [{ type: 'drink' }, { type: 'makeBed' }, { type: 'washroom' }, { type: 'squats', target: 10 }],
  index: 2,
  upAt: '2026-12-04T07:31:00.000Z',
  tasks: [{ type: 'drink', ms: 9000 }, { type: 'makeBed', ms: 20000 }],
  thoughtUsed: true,
  awaySince: null,
  exitAt: null,
};
const WALL = Date.parse('2026-12-04T07:40:00Z');

test('a reopened page carries on from the step it had reached, and that step starts over', () => {
  const rs = resumeRoutine(PROGRESS, 5000, WALL, null);
  assert.deepEqual(rs, { ...startRoutine(PROGRESS.steps, 5000), index: 2 });
  assert.equal(rs.done, false);
  assert.equal(rs.heldMs, 0);
});

test('any routine the page builds, squats and all, can be carried on', () => {
  for (const steps of [buildRoutine('morning', seededRng(1), { squats: true }), buildRoutine('recheck', seededRng(1))]) {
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
    { ...PROGRESS, steps: [{ type: 'prompt', id: 'cartwheel' }] },
    { ...PROGRESS, steps: [{ type: 'squats' }] },
    { ...PROGRESS, steps: [...PROGRESS.steps, ...PROGRESS.steps] },
    { ...PROGRESS, tasks: 'x' },
    { ...PROGRESS, tasks: [PROGRESS.tasks[0]] },
    { ...PROGRESS, tasks: [PROGRESS.tasks[0], { type: 'makeBed', ms: -1 }] },
    { ...PROGRESS, upAt: 'soon' },
    { ...PROGRESS, thoughtUsed: 'yes' },
  ];
  for (const progress of unusable) assert.equal(resumeRoutine(progress, 0, WALL, null), null, JSON.stringify(progress));
});

test('lying back in bed restarts a resumed routine from the first step', () => {
  const lying = { state: 'lying', person: body(), objects: [], aspect: 1 };
  const rs = stepRoutine(resumeRoutine(PROGRESS, 5000, WALL, 2000), lying, 5000);
  assert.equal(rs.index, 0);
  assert.equal(rs.restarts, 1);
});

const morningSoFar = { steps: PROGRESS.steps, upAt: null, tasks: [], thoughtUsed: false, resume: null };

test('before the routine starts, progress gives its steps from the first one', () => {
  assert.deepEqual(routineProgress(null, morningSoFar, 5000, WALL), { steps: PROGRESS.steps, index: 0, upAt: null, tasks: [], thoughtUsed: false, awaySince: null, exitAt: null });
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
