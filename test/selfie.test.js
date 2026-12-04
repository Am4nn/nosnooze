import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMark, markFrom, matchesMark, SELFIE_HOLD_MS, SELFIE_TIMEOUT_MS, selfieStep, startSelfie } from '../public/js/logic/selfie.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { body, SHOULDER_WIDTH, WIDE, widen } from './helpers/body.js';

const NOSE = 0;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
// The standing body: nose at (0.5, 0.15), shoulders at (0.55, 0.25) and (0.45, 0.25).
const MARK = { nose: { x: 0.5, y: 0.15 }, leftShoulder: { x: 0.55, y: 0.25 }, rightShoulder: { x: 0.45, y: 0.25 } };
// Moves the nose and both shoulders by `dx` shoulder widths to the side.
const shifted = (dx) => body({ [NOSE]: { x: 0.5 + dx * SHOULDER_WIDTH, y: 0.15 }, [LEFT_SHOULDER]: { x: 0.55 + dx * SHOULDER_WIDTH }, [RIGHT_SHOULDER]: { x: 0.45 + dx * SHOULDER_WIDTH } });
const standing = (person = body(), extra = {}) => ({ state: 'standing', person, aspect: 1, bed: null, ...extra });
// The standing body's hips are at (0.5, 0.5).
const BED_UNDER_HIPS = boxPolygon({ x: 0.3, y: 0.4, w: 0.4, h: 0.3 });
const BED_ASIDE = boxPolygon({ x: 0, y: 0.6, w: 0.2, h: 0.3 });

function run(selfie, obs, from, to, every = 50) {
  for (let t = from; t <= to; t += every) selfie = selfieStep(selfie, obs, t);
  return selfie;
}

test('a mark is the nose and both shoulders in frame space', () => {
  assert.deepEqual(markFrom(body(), 1), MARK);
  const wide = markFrom(widen(body()), WIDE);
  assert.ok(Math.abs(wide.leftShoulder.x - wide.rightShoulder.x - SHOULDER_WIDTH) < 1e-9);
});

test('a pose matches its mark within 0.15 of a shoulder width, and not 0.2 off', () => {
  assert.equal(matchesMark(body(), MARK, 1), true);
  assert.equal(matchesMark(shifted(0.14), MARK, 1), true);
  assert.equal(matchesMark(shifted(-0.14), MARK, 1), true);
  assert.equal(matchesMark(shifted(0.2), MARK, 1), false);
  assert.equal(matchesMark(body({ [NOSE]: { y: 0.15 + 0.2 * SHOULDER_WIDTH } }), MARK, 1), false);
});

test('the match is judged in frame space, so a wide picture is not stretched', () => {
  const mark = markFrom(widen(body()), WIDE);
  assert.equal(matchesMark(widen(shifted(0.14)), mark, WIDE), true);
  assert.equal(matchesMark(widen(shifted(0.2)), mark, WIDE), false);
});

test('a hidden shoulder or nose never matches', () => {
  assert.equal(matchesMark(body({ [LEFT_SHOULDER]: { visibility: 0.3 } }), MARK, 1), false);
  assert.equal(matchesMark(body({ [RIGHT_SHOULDER]: { visibility: 0.3 } }), MARK, 1), false);
  assert.equal(matchesMark(body({ [NOSE]: { visibility: 0.3 } }), MARK, 1), false);
});

test('only a mark of three finite points passes as one', () => {
  assert.equal(isMark(MARK), true);
  for (const bad of [null, [], {}, { ...MARK, chin: { x: 0, y: 0 } }, { ...MARK, nose: { x: 0 } }, { ...MARK, nose: { x: 0, y: Infinity } }, { ...MARK, nose: { x: '0.5', y: 0.1 } }, { ...MARK, nose: { x: 0, y: 0, z: 0 } }]) {
    assert.equal(isMark(bad), false, JSON.stringify(bad));
  }
});

test('the first selfie is taken once they stand still, face and shoulders in view, for 1 s', () => {
  const held = run(startSelfie(null, 0), standing(), 0, SELFIE_HOLD_MS - 50);
  assert.equal(held.result, null);
  assert.equal(selfieStep(held, standing(), SELFIE_HOLD_MS).result, 'capture');
  const faceHidden = run(startSelfie(null, 0), standing(body({ [NOSE]: { visibility: 0.2 } })), 0, 5000);
  assert.equal(faceHidden.result, null);
});

test('the first hold starts over when they move, so the picture is a still one', () => {
  let selfie = run(startSelfie(null, 0), standing(), 0, 800);
  selfie = selfieStep(selfie, standing(shifted(0.5)), 850);
  assert.equal(selfieStep(selfie, standing(shifted(0.5)), 1100).result, null);
  assert.equal(run(selfie, standing(shifted(0.5)), 900, 1900).result, 'capture');
});

test('later mornings are taken only on the mark, held 1 s', () => {
  assert.equal(run(startSelfie(MARK, 0), standing(shifted(0.3)), 0, 30_000).result, null);
  const onMark = run(startSelfie(MARK, 0), standing(shifted(0.1)), 0, SELFIE_HOLD_MS - 50);
  assert.equal(onMark.result, null);
  assert.equal(selfieStep(onMark, standing(shifted(0.1)), SELFIE_HOLD_MS).result, 'capture');
});

test('a frame off the mark starts the hold over', () => {
  let selfie = run(startSelfie(MARK, 0), standing(), 0, 900);
  selfie = selfieStep(selfie, standing(shifted(0.3)), 950);
  assert.equal(run(selfie, standing(), 1000, 1900).result, null);
  assert.equal(selfieStep(run(selfie, standing(), 1000, 1900), standing(), 2000).result, 'capture');
});

test('a frame or a few that found nobody, up to 200 ms, keep the hold, take nothing, and a longer gap starts it over', () => {
  const unseen = standing(null);
  const held = run(startSelfie(MARK, 0), standing(), 0, SELFIE_HOLD_MS - 50);
  const missed = run(held, unseen, SELFIE_HOLD_MS, SELFIE_HOLD_MS + 150);
  assert.deepEqual([missed.hold, missed.result], [held.hold, null]);
  assert.equal(selfieStep(missed, standing(), SELFIE_HOLD_MS + 200).result, 'capture');
  assert.equal(selfieStep(missed, unseen, SELFIE_HOLD_MS + 200).hold, null);
});

test('hips in the bed never capture, even standing on the mark', () => {
  for (const mark of [null, MARK]) {
    assert.equal(run(startSelfie(mark, 0), standing(body(), { bed: BED_UNDER_HIPS }), 0, SELFIE_TIMEOUT_MS).result, 'timeout');
  }
  assert.equal(run(startSelfie(MARK, 0), standing(body(), { bed: BED_ASIDE }), 0, SELFIE_HOLD_MS).result, 'capture');
});

test('only a standing person is ever taken', () => {
  for (const state of ['lying', 'sitting', 'away']) {
    assert.equal(run(startSelfie(MARK, 0), standing(body(), { state }), 0, SELFIE_TIMEOUT_MS).result, 'timeout', state);
  }
});

test('nobody in place for 60 s skips it, and a decided selfie stays decided', () => {
  const waiting = run(startSelfie(MARK, 0), null, 0, SELFIE_TIMEOUT_MS - 50);
  assert.equal(waiting.result, null);
  const skipped = selfieStep(waiting, null, SELFIE_TIMEOUT_MS);
  assert.equal(skipped.result, 'timeout');
  assert.equal(selfieStep(skipped, standing(), SELFIE_TIMEOUT_MS + 5000), skipped);
  const taken = run(startSelfie(MARK, 0), standing(), 0, SELFIE_HOLD_MS);
  assert.equal(run(taken, null, SELFIE_HOLD_MS, SELFIE_TIMEOUT_MS * 2).result, 'capture');
});

test('a hold still filling when the minute is up is too late', () => {
  const late = run(startSelfie(MARK, 0), null, 0, SELFIE_TIMEOUT_MS - 500);
  assert.equal(run(late, standing(), SELFIE_TIMEOUT_MS - 400, SELFIE_TIMEOUT_MS + 1000).result, 'timeout');
});
