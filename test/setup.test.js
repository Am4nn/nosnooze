import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxPolygon } from '../public/js/logic/room.js';
import { holdFor, lieVerdict, standVerdict, startWalk, stepWalk } from '../public/js/logic/setup.js';
import { body } from './helpers/body.js';

const shifted = (dx) => body().map((p) => ({ ...p, x: p.x + dx }));
// Their hips sit at (0.5, 0.5) in the fixture; the bed is off to the left of the camera's own picture.
const BED = boxPolygon({ x: 0.05, y: 0.4, w: 0.3, h: 0.3 });
const DOOR = boxPolygon({ x: 0.8, y: 0.2, w: 0.1, h: 0.5 });
const seen = (state, dx = 0) => ({ state, person: shifted(dx) });
const away = { state: 'away', person: null };

test('lying counts only with the hips on the bed outline; nobody in view leaves it open', () => {
  assert.equal(lieVerdict(seen('lying', -0.3), BED), 'yes');
  assert.equal(lieVerdict(seen('lying'), BED), 'outside');
  assert.equal(lieVerdict(seen('sitting', -0.3), BED), 'up');
  assert.equal(lieVerdict(away, BED), 'away');
});

test('standing counts anywhere clear of the bed, never on it, and only standing with knees in view', () => {
  assert.equal(standVerdict(seen('standing'), BED), 'yes');
  assert.equal(standVerdict(seen('standing', -0.3), BED), 'onBed');
  assert.equal(standVerdict(seen('sitting'), BED), 'notUp');
  assert.equal(standVerdict(away, BED), 'away');
  assert.equal(standVerdict(seen('standing', -0.3), null), 'yes');
});

test('upright with the legs hidden names what hides them, and still starts the hold over', () => {
  assert.equal(standVerdict({ ...seen('sitting'), legsHidden: true, blockedBy: null }, BED), 'legsHidden');
  assert.equal(standVerdict({ ...seen('sitting'), legsHidden: true, blockedBy: 'chair' }, BED), 'chair');
  assert.equal(holdFor(1200, 'chair', 100), 0);
});

test('a hold grows on yes, waits while nobody is seen, starts over on anything else, and one late frame adds at most 1 s', () => {
  assert.equal(holdFor(1200, 'yes', 100), 1300);
  assert.equal(holdFor(1200, 'yes', 4000), 2200);
  assert.equal(holdFor(1200, 'away', 100), 1200);
  assert.equal(holdFor(1200, 'outside', 100), 0);
});

// Seen at `from`, gone for `goneMs`, then back at `to` for long enough to count.
function walk(from, to, goneMs = 4000) {
  let w = stepWalk(startWalk(), seen('standing', from), 0, DOOR);
  for (let t = 500; t <= goneMs; t += 500) w = stepWalk(w, away, t, DOOR);
  for (let t = goneMs + 500; t <= goneMs + 3000; t += 500) w = stepWalk(w, seen('standing', to), t, DOOR);
  return w;
}

test('a walk out of the washroom door and back counts after a short absence, and says whether it used that door', () => {
  const through = walk(0.35, 0.35);
  assert.equal(through.through, true);
  assert.ok(through.awayMs >= 2000);
  assert.equal(walk(-0.3, 0.35).through, false);
  assert.equal(walk(0.35, -0.3).through, false);
});

test('a dropout of a moment is no walk at all', () => {
  const w = walk(0.35, 0.35, 1000);
  assert.equal(w.awayMs, null);
  assert.equal(w.through, undefined);
});
