import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQuiet } from '../public/js/logic/quiet.js';
import { startRoutine } from '../public/js/logic/routine.js';
import { enqueue, LINES, voiceStep } from '../public/js/logic/voice.js';

const STEPS = [{ type: 'prompt', id: 'armsOut' }, { type: 'drink' }, { type: 'squats', target: 10 }, { type: 'washroom' }, { type: 'makeBed' }];
const RS = startRoutine(STEPS, 0);
const QUIET = startQuiet(0);
const seen = (over = {}) => ({ stage: 'routine', recheck: false, rs: RS, cue: null, quiet: QUIET, selfie: null, passed: false, ...over });
const at = (index, over = {}) => ({ ...RS, index, ...over });
// Lines for one frame, with no repeat due.
const say = (before, after) => voiceStep(Infinity, before, after, 1000).lines;

test('every line the guide can say has its words, with no stage directions or line breaks', () => {
  const ids = ['up', 'recheck', 'next', 'drink', 'makeBed', 'checkingBed', 'fixBed', 'washroom', 'tooQuick', 'wrongDoor', 'welcomeBack', 'squats',
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'armsOut', 'handsOnHips', 'handsOnHead', 'turnLeft', 'turnRight', 'stepBack',
    'stepIntoView', 'kneesOut', 'legsHidden', 'backInBed', 'musicBack', 'selfieFirst', 'selfieSpot', 'done'];
  assert.deepEqual(Object.keys(LINES), ids);
  for (const text of Object.values(LINES)) assert.match(text, /^[^\n[\]]+$/);
  const prompts = readFileSync(new URL('../public/js/logic/gestures.js', import.meta.url), 'utf8');
  for (const id of ['armsOut', 'handsOnHips', 'handsOnHead', 'turnLeft', 'turnRight', 'stepBack']) assert.match(prompts, new RegExp(`id: '${id}'`));
});

test('nothing is said during the countdown, the ring, or the up and thought views', () => {
  const ring = seen({ stage: 'ring', rs: null, quiet: null });
  assert.deepEqual(voiceStep(0, { ...ring, stage: 'countdown' }, ring, 60_000), { lines: [], repeatAt: 90_000 });
  assert.deepEqual(say(ring, { ...ring, stage: 'up', quiet: QUIET }), []);
  assert.deepEqual(say({ ...ring, stage: 'up', quiet: QUIET }, { ...ring, stage: 'thought', quiet: QUIET }), []);
});

test('the routine starts with the morning greeting, or the re-check one, then the first step', () => {
  assert.deepEqual(say(seen({ stage: 'thought', rs: null }), seen()), ['up', 'armsOut']);
  assert.deepEqual(say({}, seen({ recheck: true, quiet: null })), ['recheck', 'armsOut']);
  // Back in bed by the time it starts, they hear the song is back and the first step, not the greeting.
  const inBed = seen({ rs: { ...RS, inBed: true, lyingSinceMs: 0 }, quiet: { on: false, why: 'lying' } });
  assert.deepEqual(say(seen({ stage: 'thought', rs: null }), inBed), ['backInBed', 'armsOut']);
});

test('each step after the first: next, then its own line; a stretch swapped in place is only named', () => {
  assert.deepEqual(say(seen(), seen({ rs: at(1) })), ['next', 'drink']);
  assert.deepEqual(say(seen({ rs: at(1) }), seen({ rs: at(2) })), ['next', 'squats']);
  assert.deepEqual(say(seen({ rs: at(3) }), seen({ rs: at(4) })), ['next', 'makeBed']);
  const swapped = { ...RS, steps: [{ type: 'prompt', id: 'turnRight' }, ...STEPS.slice(1)] };
  assert.deepEqual(say(seen(), seen({ rs: swapped })), ['turnRight']);
  assert.deepEqual(say(seen(), seen()), []);
});

test('each squat counted says its number, and the tenth comes before the next step', () => {
  const squats = (count) => at(2, { squats: { ...RS.squats, count } });
  assert.deepEqual(say(seen({ rs: squats(0) }), seen({ rs: squats(1) })), ['one']);
  assert.deepEqual(say(seen({ rs: squats(6) }), seen({ rs: squats(7) })), ['seven']);
  assert.deepEqual(say(seen({ rs: squats(9) }), seen({ rs: at(3) })), ['ten', 'next', 'washroom']);
  // The last step's tenth squat ends the routine, with no next.
  const last = { ...startRoutine([{ type: 'squats', target: 10 }], 0) };
  assert.deepEqual(say(seen({ rs: { ...last, squats: { ...last.squats, count: 9 } } }), seen({ stage: 'done', rs: { ...last, index: 1, done: true } })), ['ten']);
});

test('what the screen asks beyond the step is said as it first shows: the bed check, the washroom trip and the hints', () => {
  for (const cue of ['checkingBed', 'fixBed', 'tooQuick', 'wrongDoor', 'welcomeBack', 'stepIntoView', 'kneesOut', 'legsHidden']) {
    assert.deepEqual(say(seen(), seen({ cue })), [cue]);
    assert.deepEqual(say(seen({ cue }), seen({ cue })), []);
  }
  assert.deepEqual(say(seen({ cue: 'checkingBed' }), seen({ cue: 'fixBed' })), ['fixBed']);
});

test('the song coming back says why: back in bed, or the music is back after a stall or a long time away', () => {
  assert.deepEqual(say(seen(), seen({ quiet: { on: false, why: 'lying' } })), ['backInBed']);
  for (const why of ['stuck', 'washroom']) {
    const back = { on: false, why };
    assert.deepEqual(say(seen(), seen({ quiet: back })), ['musicBack']);
    assert.deepEqual(say(seen({ quiet: back }), seen({ quiet: back })), []);
  }
  assert.deepEqual(say(seen({ quiet: { on: false, why: 'stuck' } }), seen()), []);
});

test('the morning passing says done, and the selfie says where to stand as it starts', () => {
  const done = seen({ stage: 'done', rs: at(5, { done: true }) });
  assert.deepEqual(say(done, { ...done, passed: true }), ['done']);
  assert.deepEqual(say({ ...done, passed: true }, { ...done, passed: true }), []);
  assert.deepEqual(say({ ...done, passed: true }, { ...done, passed: true, selfie: { mark: null } }), ['selfieFirst']);
  assert.deepEqual(say({ ...done, passed: true }, { ...done, passed: true, selfie: { mark: { nose: {} } } }), ['selfieSpot']);
});

test('a step that makes no progress hears its line again every 30 s, or the hint while one shows', () => {
  const still = seen();
  assert.deepEqual(voiceStep(30_000, still, still, 29_999), { lines: [], repeatAt: 30_000 });
  assert.deepEqual(voiceStep(30_000, still, still, 30_000), { lines: ['armsOut'], repeatAt: 60_000 });
  const hinted = seen({ cue: 'kneesOut' });
  assert.deepEqual(voiceStep(30_000, hinted, hinted, 30_000).lines, ['kneesOut']);
  // Progress, or a line said, starts the 30 s over.
  assert.deepEqual(voiceStep(30_000, still, seen({ rs: { ...RS, heldMs: 100 } }), 25_000), { lines: [], repeatAt: 55_000 });
  assert.deepEqual(voiceStep(30_000, still, seen({ cue: 'kneesOut' }), 25_000), { lines: ['kneesOut'], repeatAt: 55_000 });
});

test('no repeat while away on the washroom step, while back in bed, or before the routine', () => {
  const away = seen({ rs: at(3, { awaySinceMs: 0 }) });
  assert.deepEqual(voiceStep(0, away, away, 60_000), { lines: [], repeatAt: 90_000 });
  const back = seen({ rs: at(3) });
  assert.deepEqual(voiceStep(0, back, back, 60_000).lines, ['washroom']);
  const inBed = seen({ rs: { ...RS, inBed: true } });
  assert.deepEqual(voiceStep(0, inBed, inBed, 60_000).lines, []);
  const ring = seen({ stage: 'ring', rs: null, quiet: null });
  assert.deepEqual(voiceStep(0, ring, ring, 60_000).lines, []);
});

test('a squat count takes the place of whatever is waiting; other lines wait their turn, once each', () => {
  assert.deepEqual(enqueue([], ['next', 'squats']), ['next', 'squats']);
  assert.deepEqual(enqueue(['squats', 'one'], ['two']), ['two']);
  assert.deepEqual(enqueue(['two'], ['three', 'next', 'drink']), ['three', 'next', 'drink']);
  assert.deepEqual(enqueue(['kneesOut'], ['kneesOut', 'musicBack']), ['kneesOut', 'musicBack']);
});
