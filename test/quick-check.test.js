import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escalatedCheck, quickCheck, startRecheck } from '../public/js/logic/quick-check.js';
import { boxPolygon } from '../public/js/logic/room.js';

const LYING = JSON.parse(readFileSync(new URL('./fixtures/poses/lying.json', import.meta.url), 'utf8'));
// The lying fixture's hips are at about (0.45, 0.6): one bed around them, one across the room.
const BED = boxPolygon({ x: 0.3, y: 0.4, w: 0.4, h: 0.4 });
const OTHER_BED = boxPolygon({ x: 0.8, y: 0.05, w: 0.15, h: 0.15 });
const EMPTY_ROOM = { state: 'away', person: null, up: false, bed: BED, bedMaybeTaken: false, lit: true };
const STANDING = { ...EMPTY_ROOM, state: 'standing' };
const IN_BED = { state: 'lying', person: LYING, up: false, bed: BED, bedMaybeTaken: true, lit: true };
const UP = { ...STANDING, up: true };

// Feeds the same reading every 100 ms from `fromMs` to `toMs`, and returns the check as it stands then.
function run(look, check, seen, fromMs, toMs) {
  let next = check;
  for (let t = fromMs; t <= toMs; t += 100) next = look(next, seen, t);
  return next;
}
const quick = (check, seen, fromMs, toMs) => run(quickCheck, check, seen, fromMs, toMs);
const escalated = (check, seen, fromMs, toMs) => run(escalatedCheck, check, seen, fromMs, toMs);

test('standing anywhere in view for 3 s counts as up, and a shorter stand does not', () => {
  assert.equal(quick(startRecheck(0), STANDING, 0, 2900).up, null);
  const check = quick(startRecheck(0), STANDING, 0, 3000);
  assert.deepEqual([check.up, check.decision], ['standing', null]);
  assert.equal(quick(startRecheck(0), { ...STANDING, bed: null, lit: false }, 0, 3000).up, 'standing');
});

test('the bed seen empty in the light for 10 s counts as up', () => {
  assert.equal(quick(startRecheck(0), EMPTY_ROOM, 0, 9900).up, null);
  assert.equal(quick(startRecheck(0), EMPTY_ROOM, 0, 10_000).up, 'bed empty');
  assert.equal(quick(startRecheck(0), { ...EMPTY_ROOM, state: 'sitting' }, 0, 10_000).up, 'bed empty');
});

test('an empty bed never counts in the dark, with no bed to see, or with anything in the bed area', () => {
  for (const seen of [{ ...EMPTY_ROOM, lit: false }, { ...EMPTY_ROOM, bed: null }, { ...EMPTY_ROOM, bedMaybeTaken: true }]) {
    assert.equal(quick(startRecheck(0), seen, 0, 60_000).up, null, JSON.stringify(seen));
  }
});

test('in the quick window, once up they stay up while they walk about or leave the picture, and nothing is decided for them', () => {
  let check = quick(startRecheck(0), STANDING, 0, 3000);
  check = quick(check, { ...STANDING, state: 'sitting', bedMaybeTaken: true }, 3100, 20_000);
  check = quick(check, null, 20_100, 30_000);
  assert.deepEqual([check.up, check.decision], ['standing', null]);
});

test('lying in the bed takes the button away at once, and after 3 s takes it full screen', () => {
  let check = quick(startRecheck(0), STANDING, 0, 3000);
  check = quickCheck(check, IN_BED, 3100);
  assert.deepEqual([check.up, check.decision], [null, null]);
  check = quick(check, IN_BED, 3200, 6000);
  assert.equal(check.decision, null);
  check = quickCheck(check, IN_BED, 6100);
  assert.deepEqual([check.up, check.decision, check.why], [null, 'escalate', 'in bed']);
  // Standing again before the 3 s is up keeps the window, but they have to be seen up again for the button.
  check = quick(quick(startRecheck(0), STANDING, 0, 3000), IN_BED, 3100, 5000);
  check = quick(check, STANDING, 5100, 7000);
  assert.deepEqual([check.up, check.decision], [null, null]);
  assert.equal(quick(check, STANDING, 7100, 8100).up, 'standing');
});

test('lying in the bed for 3 s from the start takes it full screen; lying elsewhere does not count as in bed', () => {
  assert.equal(quick(startRecheck(0), IN_BED, 0, 2900).decision, null);
  const check = quick(startRecheck(0), IN_BED, 0, 3000);
  assert.deepEqual([check.decision, check.why], ['escalate', 'in bed']);
  assert.equal(quick(startRecheck(0), { ...IN_BED, bed: null }, 0, 3000).decision, 'escalate');
  assert.equal(quick(startRecheck(0), { ...IN_BED, bed: OTHER_BED, bedMaybeTaken: false }, 0, 5000).decision, null);
});

test('a frame missing, or a change of posture, starts the hold over', () => {
  let check = quick(startRecheck(0), STANDING, 0, 2000);
  check = quickCheck(check, null, 2100);
  assert.equal(quick(check, STANDING, 2200, 5100).up, null);
  assert.equal(quick(check, STANDING, 2200, 5200).up, 'standing');
  check = quick(startRecheck(0), STANDING, 0, 2000);
  assert.equal(quick(check, { ...STANDING, state: 'sitting', bedMaybeTaken: true }, 2100, 2100).standingSince, null);
});

test('with no click in 2 minutes it goes full screen, whether or not they were seen up', () => {
  for (const seen of [STANDING, { ...EMPTY_ROOM, lit: false }, { ...EMPTY_ROOM, bed: null }, null]) {
    assert.equal(quick(startRecheck(1000), seen, 1000, 120_900).decision, null);
    const check = quickCheck(quick(startRecheck(1000), seen, 1000, 120_900), seen, 121_000);
    assert.deepEqual([check.decision, check.why], ['escalate', 'unanswered']);
  }
});

test('full screen, the button waits until the presence reading has them up, and standing alone is not enough', () => {
  assert.equal(escalated(startRecheck(0), STANDING, 0, 60_000).up, null);
  assert.equal(escalated(startRecheck(0), EMPTY_ROOM, 0, 60_000).up, null);
  assert.equal(escalated(startRecheck(0), IN_BED, 0, 60_000).up, null);
  const check = escalatedCheck(startRecheck(0), UP, 100);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
  // Walking about out of view for a little while, they are still up.
  assert.deepEqual([escalated(check, EMPTY_ROOM, 200, 20_100).up, escalated(check, null, 200, 20_100).songBack], ['seen up', null]);
});

test('full screen, lying back in bed takes the button away at once and brings the song back after 3 s', () => {
  let check = escalatedCheck(startRecheck(0), UP, 100);
  check = escalatedCheck(check, IN_BED, 200);
  assert.deepEqual([check.up, check.songBack], [null, null]);
  check = escalated(check, IN_BED, 300, 3100);
  assert.equal(check.songBack, null);
  check = escalatedCheck(check, IN_BED, 3200);
  assert.deepEqual([check.up, check.songBack], [null, 'lying']);
  check = escalatedCheck(check, UP, 3300);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
});

test('full screen, someone taken to be lying unseen in the bed counts as in bed', () => {
  const unseen = { ...IN_BED, unseenInBed: true };
  const check = escalated(escalatedCheck(startRecheck(0), UP, 100), unseen, 200, 3200);
  assert.deepEqual([check.up, check.songBack], [null, 'lying']);
});

test('full screen, walking off out of the picture for 20 s stops counting as up and brings the song back', () => {
  let check = escalatedCheck(startRecheck(0), UP, 100);
  check = escalated(check, EMPTY_ROOM, 200, 20_100);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
  check = escalatedCheck(check, EMPTY_ROOM, 20_200);
  assert.deepEqual([check.up, check.songBack], [null, 'gone']);
  // Lying where the detector loses them looks the same, and only being seen up again counts.
  check = escalated(check, EMPTY_ROOM, 20_300, 200_000);
  assert.deepEqual([check.up, check.songBack], [null, 'gone']);
  check = escalatedCheck(check, UP, 200_100);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
});

test('full screen, a camera out for 20 s stops counting as up and brings the song back', () => {
  let check = escalated(escalatedCheck(startRecheck(0), UP, 100), null, 200, 20_100);
  assert.equal(check.up, 'seen up');
  check = escalatedCheck(check, null, 20_200);
  assert.deepEqual([check.up, check.songBack], [null, 'gone']);
});

test('full screen, a moment out of view or in view does not add up to 20 s gone', () => {
  let check = escalatedCheck(startRecheck(0), UP, 100);
  check = escalated(check, EMPTY_ROOM, 200, 15_000);
  check = escalatedCheck(check, STANDING, 15_100);
  check = escalated(check, EMPTY_ROOM, 15_200, 30_000);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
});

test('full screen, up with no click for 3 minutes brings the song back, and the button stays', () => {
  let check = escalatedCheck(startRecheck(0), UP, 1000);
  check = escalated(check, STANDING, 1100, 180_900);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
  check = escalatedCheck(check, STANDING, 181_000);
  assert.deepEqual([check.up, check.songBack], ['seen up', 'unclicked']);
  // Seen up afresh after losing them, the 3 minutes start over.
  check = escalated(check, EMPTY_ROOM, 181_100, 201_100);
  check = escalatedCheck(check, UP, 201_200);
  assert.deepEqual([check.up, check.songBack], ['seen up', null]);
});

test('a fresh look on the same clock forgets who was seen but keeps the window', () => {
  const up = quick(startRecheck(1000), STANDING, 1000, 4000);
  const fresh = startRecheck(up.startedMs);
  assert.deepEqual([fresh.up, fresh.startedMs], [null, 1000]);
  assert.equal(quickCheck(quick(fresh, null, 5000, 120_900), null, 121_000).decision, 'escalate');
});
