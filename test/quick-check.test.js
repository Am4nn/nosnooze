import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quickCheck, startQuickCheck } from '../public/js/logic/quick-check.js';
import { boxPolygon } from '../public/js/logic/room.js';

const LYING = JSON.parse(readFileSync(new URL('./fixtures/poses/lying.json', import.meta.url), 'utf8'));
// The lying fixture's hips are at about (0.45, 0.6): one bed around them, one across the room.
const BED = boxPolygon({ x: 0.3, y: 0.4, w: 0.4, h: 0.4 });
const OTHER_BED = boxPolygon({ x: 0.8, y: 0.05, w: 0.15, h: 0.15 });
const EMPTY_ROOM = { state: 'away', person: null, bed: BED, bedMaybeTaken: false, lit: true };
const STANDING = { ...EMPTY_ROOM, state: 'standing' };
const IN_BED = { state: 'lying', person: LYING, bed: BED, bedMaybeTaken: true, lit: true };

// Feeds the same reading every 100 ms from `fromMs` to `toMs`, and returns the check as it stands then.
function run(check, seen, fromMs, toMs) {
  let next = check;
  for (let t = fromMs; t <= toMs; t += 100) next = quickCheck(next, seen, t);
  return next;
}

test('standing anywhere in view for 3 s passes, and a shorter stand does not', () => {
  assert.equal(run(startQuickCheck(0), STANDING, 0, 2900).decision, null);
  const check = run(startQuickCheck(0), STANDING, 0, 3000);
  assert.deepEqual([check.decision, check.why], ['pass', 'standing']);
  assert.equal(run(startQuickCheck(0), { ...STANDING, bed: null, lit: false }, 0, 3000).decision, 'pass');
});

test('the bed seen empty in the light for 10 s passes', () => {
  assert.equal(run(startQuickCheck(0), EMPTY_ROOM, 0, 9900).decision, null);
  const check = run(startQuickCheck(0), EMPTY_ROOM, 0, 10_000);
  assert.deepEqual([check.decision, check.why], ['pass', 'bed empty']);
  assert.equal(run(startQuickCheck(0), { ...EMPTY_ROOM, state: 'sitting' }, 0, 10_000).decision, 'pass');
});

test('an empty bed never passes in the dark, with no bed to see, or with anything in the bed area', () => {
  for (const seen of [{ ...EMPTY_ROOM, lit: false }, { ...EMPTY_ROOM, bed: null }, { ...EMPTY_ROOM, bedMaybeTaken: true }]) {
    assert.equal(run(startQuickCheck(0), seen, 0, 60_000).decision, null, JSON.stringify(seen));
  }
});

test('lying in the bed for 3 s takes it full screen; lying elsewhere does not count as in bed', () => {
  assert.equal(run(startQuickCheck(0), IN_BED, 0, 2900).decision, null);
  const check = run(startQuickCheck(0), IN_BED, 0, 3000);
  assert.deepEqual([check.decision, check.why], ['escalate', 'in bed']);
  assert.equal(run(startQuickCheck(0), { ...IN_BED, bed: null }, 0, 3000).decision, 'escalate');
  assert.equal(run(startQuickCheck(0), { ...IN_BED, bed: OTHER_BED, bedMaybeTaken: false }, 0, 5000).decision, null);
});

test('a frame missing, or a change of posture, starts the hold over', () => {
  let check = run(startQuickCheck(0), STANDING, 0, 2000);
  check = quickCheck(check, null, 2100);
  assert.equal(run(check, STANDING, 2200, 5100).decision, null);
  assert.equal(run(check, STANDING, 2200, 5200).decision, 'pass');
  check = run(startQuickCheck(0), STANDING, 0, 2000);
  assert.equal(run(check, { ...STANDING, state: 'sitting', bedMaybeTaken: true }, 2100, 2100).standingSince, null);
});

test('with nothing decided in 3 minutes it goes full screen: in the dark, with nobody, or with no picture at all', () => {
  for (const seen of [{ ...EMPTY_ROOM, lit: false }, { ...EMPTY_ROOM, bed: null }, null]) {
    assert.equal(run(startQuickCheck(1000), seen, 1000, 180_900).decision, null);
    const check = quickCheck(run(startQuickCheck(1000), seen, 1000, 180_900), seen, 181_000);
    assert.deepEqual([check.decision, check.why], ['escalate', 'undecided']);
  }
});
