import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countdownLeft, screenModel } from '../public/js/alarm-screen.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { startRoutine } from '../public/js/logic/routine.js';

const RING = Date.parse('2026-12-03T06:30:00');
const STEPS = [{ type: 'prompt', id: 'handsOnHips' }, { type: 'drink' }];
const state = (over = {}) => ({
  session: { kind: 'morning', phase: 'ringing', startedAt: new Date(RING).toISOString() },
  stage: 'routine',
  stageAt: 0,
  obs: { state: 'standing' },
  points: null,
  level: 0.4,
  thought: null,
  steps: STEPS,
  rs: startRoutine(STEPS, 0),
  restarted: false,
  restartAt: -Infinity,
  restartTimes: [],
  countedAt: -Infinity,
  counted: null,
  bed: { pending: false, notMade: false },
  camera: 'on',
  fallback: null,
  phrase: null,
  typed: '',
  lamp: true,
  nextAt: undefined,
  unsteadySince: null,
  darkSince: null,
  pageOpenedAt: RING,
  absence: { since: null, flipAt: null },
  ...over,
});

test('with nobody seen for 45 minutes the song is quiet and the screen says why, on the ring view and in the routine', () => {
  const empty = { obs: { state: 'away' }, unsteadySince: 0, absence: { since: 0, flipAt: null }, level: 1 };
  const routine = screenModel(state(empty), 45 * 60_000, RING);
  assert.deepEqual(routine.song, { level: 0.15, mode: 'quiet' });
  assert.equal(routine.meter.label, "Quiet while nobody's here");
  assert.equal(routine.meter.value, '15');
  assert.deepEqual(routine.command, ['Step into view', '']);
  const ring = screenModel(state({ ...empty, stage: 'ring' }), 45 * 60_000, RING);
  assert.deepEqual(ring.ring, ["Quiet while nobody's here.", 'Get up.', '']);
  assert.equal(screenModel(state(empty), 45 * 60_000 - 1, RING).song.mode, 'max');
});

test('after lying down the screen restarts: red get up, band for 2 s, full volume, again, one mark', () => {
  const lying = state({ obs: { state: 'lying' }, unsteadySince: 900, restarted: true, restartAt: 1000, restartTimes: [RING + 60_000], level: 1 });
  const m = screenModel(lying, 1500, RING + 61_000);
  assert.deepEqual(m.command, ['Get up', 'r']);
  assert.equal(m.band, true);
  assert.equal(m.meter.label, 'Full volume');
  assert.equal(m.meter.red, true);
  assert.deepEqual(m.phase, ['Restart', 'red']);
  assert.equal(m.rows[0].state, 'again');
  assert.equal(m.song.mode, 'max');
  assert.deepEqual(m.timeline.restarts, [RING + 60_000]);
  assert.deepEqual(m.cam.tag, null);
  assert.equal(screenModel(lying, 3001, RING + 63_000).band, false);
});

test('the song reads rising while they are not up, steady while standing or in the thought, max at full, off when done', () => {
  assert.equal(screenModel(state({ obs: { state: 'sitting' }, level: 0.6 }), 0, RING).song.mode, 'rising');
  assert.equal(screenModel(state({ level: 0.5 }), 0, RING).song.mode, 'steady');
  assert.equal(screenModel(state({ obs: { state: 'lying' }, level: 1 }), 0, RING).song.mode, 'max');
  assert.equal(screenModel(state({ stage: 'thought', obs: { state: 'sitting' }, level: 0.3 }), 0, RING).song.mode, 'steady');
  assert.equal(screenModel(state({ stage: 'done', camera: 'off' }), 0, RING).song.mode, 'off');
});

test('the typing fallback shows the reason, keeps the song rising and tracks the typed words', () => {
  const typing = state({ stage: 'typing', camera: 'off', obs: null, fallback: 'stalled', phrase: 'amber anchor apple', typed: 'amber anc', level: 0.7 });
  const m = screenModel(typing, 0, RING);
  assert.deepEqual(m.command, ['Type the phrase', '']);
  assert.equal(m.sub, 'The camera stopped sending.');
  assert.equal(m.meter.label, 'Louder until it matches');
  assert.equal(m.song.mode, 'rising');
  assert.deepEqual(m.rows, []);
  assert.equal(m.cam.on, false);
  assert.deepEqual(m.typing, { phrase: 'amber anchor apple', typedWords: 1, wrong: false });
  assert.deepEqual(screenModel({ ...typing, typed: 'amber x' }, 0, RING).typing, { phrase: 'amber anchor apple', typedWords: 1, wrong: true });
});

test('knees out of view for a second asks them to step back', () => {
  const points = Array.from({ length: 33 }, (_, i) => ({ x: 600, y: 300, visible: i !== 25 && i !== 26 }));
  const m = screenModel(state({ obs: { state: 'sitting' }, points, unsteadySince: 0 }), 1000, RING);
  assert.deepEqual(m.command, ['Step back', '']);
  assert.equal(m.sub, 'I need to see your knees.');
  assert.equal(m.cam.kneesOut, true);
  assert.equal(m.cam.tag[0], 'Too close');
  assert.equal(screenModel(state({ obs: { state: 'sitting' }, points, unsteadySince: 0 }), 999, RING).command[0], 'Hands on hips');
});

test('sitting with the knees in view asks them to stand where their knees show', () => {
  const points = Array.from({ length: 33 }, () => ({ x: 600, y: 300, visible: true }));
  const m = screenModel(state({ obs: { state: 'sitting' }, points, unsteadySince: 0 }), 1000, RING);
  assert.deepEqual(m.command, ['Stand up', '']);
  assert.equal(m.sub, 'Stand where I can see your knees.');
});

test('legs hidden in the picture ask them to clear what hides them, naming the chair only when one is seen there', () => {
  const points = Array.from({ length: 33 }, (_, i) => ({ x: 600, y: 300, visible: i !== 25 && i !== 26 }));
  const hidden = (blockedBy) => state({ obs: { state: 'sitting', legsHidden: true, blockedBy }, points, unsteadySince: 0 });
  const something = screenModel(hidden(null), 1000, RING);
  assert.deepEqual([something.command, something.sub], [["Something's hiding your legs", ''], 'Move it aside, or step out from behind it.']);
  assert.equal(something.cam.kneesOut, false);
  assert.equal(something.cam.tag[0], 'You');
  const chair = screenModel(hidden('chair'), 1000, RING);
  assert.deepEqual([chair.command, chair.sub], [['Move the chair aside', ''], "It's hiding your legs."]);
  assert.deepEqual(screenModel({ ...hidden(null), stage: 'ring' }, 1000, RING).ring, ["Something's hiding your legs.", 'Move it aside.', '']);
  assert.deepEqual(screenModel({ ...hidden('chair'), stage: 'ring' }, 1000, RING).ring, ['The chair is hiding your legs.', 'Move it aside.', '']);
});

test('the thought view counts down to the routine with the source line', () => {
  const thought = { text: 'Look within.', author: 'Marcus Aurelius', work: 'Meditations', locator: 'Book 7, 59', translator: 'George Long' };
  const m = screenModel(state({ stage: 'thought', thought }), 7000, RING);
  assert.equal(m.full, 'thought');
  assert.deepEqual(m.thought, { text: 'Look within.', author: 'Marcus Aurelius', source: 'Meditations, Book 7, 59 · tr. George Long', progress: 0.5, secondsLeft: 7 });
});

test('after the pass the screen waits for the re-check with a countdown', () => {
  const passedAt = RING + 16 * 60_000;
  const session = { kind: 'morning', phase: 'passed', startedAt: new Date(RING).toISOString(), passedAt: new Date(passedAt).toISOString(), recheckDueAt: new Date(passedAt + 30 * 60_000).toISOString() };
  const m = screenModel(state({ stage: 'done', camera: 'off', session }), 0, passedAt + 60_000);
  assert.deepEqual(m.command, ['Done', 'c']);
  assert.deepEqual(m.phase, ['Waiting', 'amber']);
  assert.equal(m.meter.label, 'Re-check in');
  assert.equal(m.meter.value, '29:00');
  assert.deepEqual(m.timeline.nodes.map((n) => n.label), ['Ring 06:30', 'Done 06:46', 'Re-check 07:16']);
  assert.equal(m.timeline.wait.label, '30 min');
});

test('an early check-in looks like a morning: the full ring view, then the routine', () => {
  const session = { kind: 'early', phase: 'ringing', startedAt: new Date(RING).toISOString(), alarmAt: new Date(RING + 30 * 60_000).toISOString() };
  const ring = screenModel(state({ session, stage: 'ring' }), 0, RING);
  assert.equal(ring.full, 'ring');
  assert.deepEqual(ring.phase, ['Ringing', 'amber']);
  const routine = screenModel(state({ session }), 0, RING);
  assert.deepEqual(routine.phase, ['Routine', 'yellow']);
  assert.equal(routine.meter.label, 'Hold · move 1 of 1');
});

const REHEARSAL = { kind: 'rehearsal', phase: 'ringing', startedAt: new Date(RING - 30_000).toISOString(), ringsAt: new Date(RING).toISOString() };

test('a rehearsal counts down full screen to its ring, with the song off, and says to lie down', () => {
  const countdown = state({ session: REHEARSAL, stage: 'countdown', obs: { state: 'lying' } });
  const m = screenModel(countdown, 0, RING - 29_500);
  assert.equal(m.full, 'countdown');
  assert.equal(m.clock, '06:29');
  assert.deepEqual(m.ring, ["Rehearsal · go lie in bed like you're asleep.", 'Starts in 0:30', '']);
  assert.deepEqual(m.song, { level: 0, mode: 'off' });
  assert.equal(m.rehearsal, true);
  assert.equal(screenModel(countdown, 0, RING - 1).ring[1], 'Starts in 0:01');
});

test('only a session with a countdown counts down; a real morning never does, even with its start ahead of the clock', () => {
  assert.equal(countdownLeft(REHEARSAL, RING - 30_000), 30_000);
  assert.equal(countdownLeft(REHEARSAL, RING + 5000), 0);
  assert.equal(countdownLeft({ kind: 'morning', phase: 'ringing', startedAt: new Date(RING).toISOString() }, RING - 60_000), 0);
});

test('a rehearsal ended early says the real alarm is untouched', () => {
  const ended = { ...REHEARSAL, phase: 'stopped', endedAt: new Date(RING + 60_000).toISOString() };
  const m = screenModel(state({ session: ended, stage: 'ended', camera: 'off' }), 0, RING + 60_000);
  assert.deepEqual(m.command, ['Rehearsal over', 'c']);
  assert.equal(m.sub, 'Your real alarm is unchanged.');
});

test('the rehearsal tag stays through the ring, the routine, the wait and the demo re-check, and a real morning has none', () => {
  const ring = screenModel(state({ session: REHEARSAL, stage: 'ring' }), 0, RING);
  assert.equal(ring.rehearsal, true);
  assert.equal(ring.clock, '06:30');
  assert.deepEqual(ring.ring, ['You set this.', 'Get up.', '']);
  assert.deepEqual(ring.timeline.nodes.map((n) => n.label), ['Ring 06:30']);
  assert.equal(ring.timeline.origin, RING);
  assert.equal(screenModel(state({ session: REHEARSAL }), 0, RING).rehearsal, true);
  const passedAt = RING + 5 * 60_000;
  const waiting = { ...REHEARSAL, phase: 'passed', passedAt: new Date(passedAt).toISOString(), recheckDueAt: new Date(passedAt + 60_000).toISOString() };
  const wait = screenModel(state({ session: waiting, stage: 'done', camera: 'off' }), 0, passedAt);
  assert.equal(wait.rehearsal, true);
  assert.equal(wait.meter.value, '1:00');
  assert.deepEqual(wait.timeline.nodes.map((n) => n.label), ['Ring 06:30', 'Done 06:35', 'Re-check 06:36']);
  assert.equal(wait.timeline.wait, null);
  const recheck = { kind: 'recheck', phase: 'ringing', startedAt: new Date(passedAt + 60_000).toISOString(), rehearsal: true };
  assert.equal(screenModel(state({ session: recheck }), 0, passedAt + 60_000).rehearsal, true);
  assert.equal(screenModel(state(), 0, RING).rehearsal, false);
});

test('a bed judged not made says to walk over to it and come back, since turning on the spot is no visit', () => {
  const steps = [{ type: 'makeBed' }];
  const m = screenModel(state({ steps, rs: startRoutine(steps, 0), bed: { pending: false, notMade: true } }), 0, RING);
  assert.deepEqual(m.command, ['Fix the bed', '']);
  assert.equal(m.sub, 'Walk over to it, then come back.');
});

test('a morning stopped while it waited for its re-check says stopped, not the countdown', () => {
  const passedAt = RING + 16 * 60_000;
  const session = { kind: 'morning', phase: 'stopped', startedAt: new Date(RING).toISOString(), passedAt: new Date(passedAt).toISOString(), recheckDueAt: new Date(passedAt + 30 * 60_000).toISOString(), endedAt: new Date(passedAt + 60_000).toISOString() };
  const m = screenModel(state({ stage: 'done', camera: 'off', session }), 0, passedAt + 60_000);
  assert.deepEqual(m.command, ['Stopped', 'c']);
  assert.equal(m.meter.kind, 'none');
});

test('a passed re-check names the next alarm with its date', () => {
  const session = { kind: 'recheck', phase: 'passed', startedAt: new Date(RING).toISOString(), passedAt: new Date(RING + 60_000).toISOString() };
  const m = screenModel(state({ stage: 'ended', camera: 'off', session, nextAt: new Date(2026, 11, 4, 6, 30).getTime() }), 0, RING);
  assert.deepEqual(m.command, ['All done', 'c']);
  assert.equal(m.sub, 'Next alarm Fri 4 Dec, 06:30.');
});

test('a washroom trip through another door says so, and a short one says it was too quick', () => {
  const steps = [{ type: 'washroom' }];
  const back = (awayMs, through) => state({ steps, rs: { ...startRoutine(steps, 0), awayMs, trip: through === undefined ? null : { exit: null, back: null, through } } });
  assert.equal(screenModel(back(181_000, false), 0, RING).sub, 'Not the washroom door. Go again.');
  assert.equal(screenModel(back(60_000), 0, RING).sub, 'Too quick. Three minutes away.');
  assert.equal(screenModel(back(null, false), 0, RING).sub, 'Three minutes away, then back here.');
});

test('the up view greets by name only when one is set', () => {
  const up = (name) => screenModel(state({ stage: 'up', name }), 6000, RING).ring;
  assert.deepEqual(up(''), ['Up.', 'Good.', 'c']);
  assert.deepEqual(up('Sam'), ['Up.', 'Good morning, Sam.', 'c']);
});

test('a dark camera asks for a light, on the ring view and in the routine, and never says they are out of frame', () => {
  const dark = { obs: { state: 'away' }, unsteadySince: 0, darkSince: 0 };
  const ring = screenModel(state({ ...dark, stage: 'ring' }), 6000, RING);
  assert.deepEqual(ring.ring, ['Too dark to see you.', 'Turn a light on.', '']);
  const routine = screenModel(state(dark), 6000, RING);
  assert.deepEqual(routine.command, ['Turn a light on', '']);
  assert.equal(routine.sub, "I can't see you in the dark.");
  assert.equal(routine.meter.kind, 'volume');
  assert.equal(routine.cam.empty, false);
  assert.deepEqual(screenModel(state(dark), 4000, RING).command, ['Step into view', '']);
  assert.equal(screenModel(state({ ...dark, stage: 'typing', camera: 'off', fallback: 'dark', phrase: 'a b', obs: null }), 61_000, RING).sub, 'Too dark to see you.');
});

test('once a trip counts, by the washroom door or after enough misses, they are only asked to stand, never sent out again', () => {
  const steps = [{ type: 'washroom' }];
  const back = (through, doorMisses) => state({ obs: { state: 'sitting' }, steps, rs: { ...startRoutine(steps, 0), awayMs: 181_000, doorMisses, trip: { exit: null, back: null, through } } });
  for (const counted of [back(true, 0), back(false, 3)]) {
    const m = screenModel(counted, 0, RING);
    assert.deepEqual(m.command, ['Stand up to finish', '']);
    assert.equal(m.sub, 'The trip counted.');
  }
  assert.equal(screenModel(back(false, 2), 0, RING).sub, 'Not the washroom door. Go again.');
});

test('lying outside the bed is not tagged as in bed', () => {
  const points = Array.from({ length: 33 }, () => ({ x: 600, y: 300, visible: true }));
  const person = Array.from({ length: 33 }, () => ({ x: 0.9, y: 0.5, visibility: 0.9 }));
  const bed = boxPolygon({ x: 0.1, y: 0.4, w: 0.4, h: 0.3 });
  assert.equal(screenModel(state({ obs: { state: 'lying', person, bed }, points }), 0, RING).cam.tag[0], 'You');
  assert.equal(screenModel(state({ obs: { state: 'lying', person, bed: null }, points }), 0, RING).cam.tag[0], 'In bed');
});
