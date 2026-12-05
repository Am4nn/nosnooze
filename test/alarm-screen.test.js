import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countdownLeft, ringTime, screenModel, standLine } from '../public/js/alarm-screen.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { startRecheck } from '../public/js/logic/quick-check.js';
import { startRoutine } from '../public/js/logic/routine.js';
import { startSelfie } from '../public/js/logic/selfie.js';

const RING = Date.parse('2026-12-03T06:30:00');
const STEPS = [{ type: 'drink' }, { type: 'washroom' }];
const state = (over = {}) => ({
  session: { kind: 'morning', phase: 'ringing', startedAt: new Date(RING).toISOString() },
  stage: 'routine',
  stageAt: 0,
  obs: { state: 'standing' },
  points: null,
  level: 0.4,
  quiet: null,
  washroomMs: 40 * 60_000,
  thought: null,
  steps: STEPS,
  rs: startRoutine(STEPS, 0),
  restarted: false,
  retries: 0,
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

test('the song reads rising while they are not up, steady while standing, quiet once up, max at full, off when done', () => {
  assert.equal(screenModel(state({ obs: { state: 'sitting' }, level: 0.6 }), 0, RING).song.mode, 'rising');
  assert.equal(screenModel(state({ level: 0.5 }), 0, RING).song.mode, 'steady');
  assert.equal(screenModel(state({ obs: { state: 'lying' }, level: 1 }), 0, RING).song.mode, 'max');
  assert.equal(screenModel(state({ stage: 'thought', obs: { state: 'sitting' }, level: 0.3, quiet: { on: true, why: 'up', idleSinceMs: 0 } }), 0, RING).song.mode, 'silent');
  assert.equal(screenModel(state({ stage: 'done', camera: 'off' }), 0, RING).song.mode, 'off');
});

test('typing stands in for a camera that is down: the reason, the song rising, the typed words, never the routine list', () => {
  const typing = state({ camera: 'off', obs: null, fallback: 'stalled', phrase: 'amber anchor apple', typed: 'amber anc', level: 0.7 });
  const m = screenModel(typing, 0, RING);
  assert.deepEqual(m.command, ['Type the phrase', '']);
  assert.equal(m.sub, 'The camera stopped sending. Trying again…');
  assert.equal(m.meter.label, 'Louder until it matches');
  assert.equal(m.song.mode, 'rising');
  assert.deepEqual(m.rows, []);
  assert.equal(m.cam.on, false);
  assert.deepEqual(m.typing, { phrase: 'amber anchor apple', typedWords: 1, wrong: false });
  assert.deepEqual(screenModel({ ...typing, typed: 'amber x' }, 0, RING).typing, { phrase: 'amber anchor apple', typedWords: 1, wrong: true });
});

test('typing takes the place of the full ring view while the camera is down, and gives way once it is back', () => {
  const down = state({ stage: 'ring', camera: 'starting', obs: null, fallback: 'camera', phrase: 'amber anchor apple' });
  const ring = screenModel(down, 0, RING);
  assert.equal(ring.full, null);
  assert.deepEqual(ring.command, ['Type the phrase', '']);
  assert.equal(ring.sub, "The camera didn't open. Trying again…");
  assert.equal(screenModel({ ...down, retries: 1 }, 0, RING).sub, "The camera didn't open. Trying again · 1 try so far");
  assert.equal(screenModel({ ...down, retries: 3 }, 0, RING).sub, "The camera didn't open. Trying again · 3 tries so far");
  // A dark room keeps its camera on, so there is nothing to try again.
  assert.equal(screenModel({ ...down, fallback: 'dark', retries: 2 }, 0, RING).sub, 'Too dark to see you.');
  const back = screenModel({ ...down, camera: 'on', fallback: null }, 0, RING);
  assert.equal(back.full, 'ring');
  assert.equal(back.typing, false);
});

test('knees out of view for a second asks them to step back', () => {
  const points = Array.from({ length: 33 }, (_, i) => ({ x: 600, y: 300, visible: i !== 25 && i !== 26 }));
  const m = screenModel(state({ obs: { state: 'sitting' }, points, unsteadySince: 0 }), 1000, RING);
  assert.deepEqual(m.command, ['Step back', '']);
  assert.equal(m.sub, 'I need to see your knees.');
  assert.equal(m.cam.kneesOut, true);
  assert.equal(m.cam.tag[0], 'Too close');
  assert.equal(screenModel(state({ obs: { state: 'sitting' }, points, unsteadySince: 0 }), 999, RING).command[0], 'Drink water');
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
  assert.equal(routine.meter.label, 'Drinking');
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
  assert.equal(m.warmUp, false);
  assert.equal(screenModel(countdown, 0, RING - 1).ring[1], 'Starts in 0:01');
});

const WARMING = { kind: 'morning', phase: 'ringing', startedAt: new Date(RING - 4 * 60_000).toISOString(), ringsAt: new Date(RING).toISOString() };

test('a morning warming up shows the clock, the time to its ring and its camera small, with the song off and no way out yet', () => {
  const m = screenModel(state({ session: WARMING, stage: 'countdown', obs: { state: 'lying' } }), 0, RING - 238_000);
  assert.equal(m.full, 'countdown');
  assert.equal(m.clock, '06:26');
  assert.deepEqual(m.ring, ['Alarm 06:30', 'Rings in 3:58', 'c']);
  assert.deepEqual(m.warmUp, { camera: 'Camera on · nothing saved' });
  assert.deepEqual(m.song, { level: 0, mode: 'off' });
  assert.equal(m.rehearsal, false);
  assert.equal(m.typing, false);
  assert.equal(m.pilot, false);
  const ringing = screenModel(state({ session: WARMING, stage: 'ring', obs: { state: 'lying' } }), 0, RING);
  assert.equal(ringing.warmUp, false);
  assert.equal(ringing.full, 'ring');
  assert.ok(ringing.pilot);
});

test('a warm-up says quietly when its camera is not ready yet, and asks for typing only once it rings', () => {
  const starting = screenModel(state({ session: WARMING, stage: 'countdown', camera: 'starting', obs: null }), 0, RING - 60_000);
  assert.equal(starting.warmUp.camera, 'Camera starting…');
  const down = { session: WARMING, fallback: 'camera', phrase: 'amber otter', obs: null };
  for (const camera of ['off', 'starting']) {
    const m = screenModel(state({ ...down, camera, stage: 'countdown' }), 0, RING - 60_000);
    assert.equal(m.warmUp.camera, 'Camera not ready · retrying', camera);
    assert.equal(m.full, 'countdown');
    assert.equal(m.typing, false);
  }
  const ringing = screenModel(state({ ...down, camera: 'off', stage: 'ring' }), 0, RING + 1000);
  assert.equal(ringing.typing.phrase, 'amber otter');
});

// A camera that fails while they get into bed must not take the countdown away from them.
test('a rehearsal with its camera down still counts down full screen, and asks for typing only once it rings', () => {
  const down = { session: REHEARSAL, fallback: 'camera', phrase: 'amber otter', typed: '', obs: null };
  const m = screenModel(state({ ...down, stage: 'countdown' }), 0, RING - 5000);
  assert.equal(m.full, 'countdown');
  assert.equal(m.ring[1], 'Starts in 0:05');
  assert.equal(m.typing, false);
  const ringing = screenModel(state({ ...down, stage: 'ring' }), 0, RING + 1000);
  assert.equal(ringing.full, null);
  assert.equal(ringing.typing.phrase, 'amber otter');
});

test('only a session with a countdown counts down; a real morning never does, even with its start ahead of the clock', () => {
  assert.equal(countdownLeft(REHEARSAL, RING - 30_000), 30_000);
  assert.equal(countdownLeft(REHEARSAL, RING + 5000), 0);
  assert.equal(countdownLeft({ kind: 'morning', phase: 'ringing', startedAt: new Date(RING).toISOString() }, RING - 60_000), 0);
  assert.equal(countdownLeft(WARMING, RING - 60_000), 60_000);
});

// The song climbs, and the timeline starts, from the ring, not from the start of the warm-up.
test('a morning that warmed up rings at its ring time', () => {
  assert.equal(ringTime(WARMING), RING);
  assert.equal(screenModel(state({ session: WARMING, stage: 'ring' }), 0, RING).timeline.origin, RING);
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
  assert.equal(screenModel(state({ session: recheck, stage: 'quick', steps: [], rs: null, recheck: startRecheck(0) }), 0, passedAt + 60_000).rehearsal, true);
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
  assert.equal(screenModel(state({ ...dark, camera: 'off', fallback: 'dark', phrase: 'a b', obs: null }), 61_000, RING).sub, 'Too dark to see you.');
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

test('the voice guide hears what the screen asks beyond the step: its hints, the bed check and the washroom trip', () => {
  const cue = (over, now = 1000) => screenModel(state(over), now, RING).cue;
  const hidden = Array.from({ length: 33 }, (_, i) => ({ x: 600, y: 300, visible: i !== 25 && i !== 26 }));
  assert.equal(cue({ obs: { state: 'away' }, unsteadySince: 0 }), 'stepIntoView');
  assert.equal(cue({ obs: { state: 'sitting' }, points: hidden, unsteadySince: 0 }), 'kneesOut');
  assert.equal(cue({ obs: { state: 'sitting', legsHidden: true, blockedBy: 'chair' }, points: hidden, unsteadySince: 0 }), 'legsHidden');
  assert.equal(cue({ obs: { state: 'sitting', legsHidden: true, blockedBy: null }, points: hidden, unsteadySince: 0 }), 'legsHidden');
  assert.equal(cue({ obs: { state: 'away' }, unsteadySince: 0 }, 999), null);
  assert.equal(cue({}), null);
  const bed = [{ type: 'makeBed' }];
  assert.equal(cue({ steps: bed, rs: startRoutine(bed, 0), bed: { pending: true, notMade: false } }), 'checkingBed');
  assert.equal(cue({ steps: bed, rs: startRoutine(bed, 0), bed: { pending: false, notMade: true } }), 'fixBed');
  const washroom = [{ type: 'washroom' }];
  const trip = (rs) => cue({ obs: { state: 'sitting' }, unsteadySince: 0, steps: washroom, rs: { ...startRoutine(washroom, 0), ...rs } });
  assert.equal(trip({ awayMs: 60_000, trip: null }), 'tooQuick');
  assert.equal(trip({ awayMs: 181_000, trip: { exit: null, back: null, through: false } }), 'wrongDoor');
  assert.equal(trip({ awayMs: 181_000, trip: { exit: null, back: null, through: true } }), 'welcomeBack');
  // Away on the washroom step is the step being done, so nothing asks them back into view.
  assert.equal(trip({ awaySinceMs: 0 }), null);
  assert.equal(cue({ stage: 'ring', obs: { state: 'away' }, unsteadySince: 0 }), null);
});

test('lying outside the bed is not tagged as in bed', () => {
  const points = Array.from({ length: 33 }, () => ({ x: 600, y: 300, visible: true }));
  const person = Array.from({ length: 33 }, () => ({ x: 0.9, y: 0.5, visibility: 0.9 }));
  const bed = boxPolygon({ x: 0.1, y: 0.4, w: 0.4, h: 0.3 });
  assert.equal(screenModel(state({ obs: { state: 'lying', person, bed }, points }), 0, RING).cam.tag[0], 'You');
  assert.equal(screenModel(state({ obs: { state: 'lying', person, bed: null }, points }), 0, RING).cam.tag[0], 'In bed');
});

test('the squats step shows the count out of ten, and the song does not read as rising mid-squat', () => {
  const steps = [{ type: 'squats', target: 10 }];
  const started = startRoutine(steps, 0);
  const m = screenModel(state({ obs: { state: 'sitting' }, unsteadySince: 0, steps, rs: { ...started, squats: { ...started.squats, count: 4 } } }), 5000, RING);
  assert.deepEqual(m.command, ['10 squats', '']);
  assert.deepEqual([m.meter.kind, m.meter.value, m.meter.unit, m.meter.p], ['hold', '4', '/ 10', 0.4]);
  assert.equal(m.song.mode, 'steady');
  assert.equal(m.rows[0].name, 'Squats');
});

const MARK = { nose: { x: 0.5, y: 0.15 }, leftShoulder: { x: 0.55, y: 0.25 }, rightShoulder: { x: 0.45, y: 0.25 } };
const PASSED_AT = RING + 16 * 60_000;
const PASSED = { kind: 'morning', phase: 'passed', startedAt: new Date(RING).toISOString(), passedAt: new Date(PASSED_AT).toISOString(), recheckDueAt: new Date(PASSED_AT + 30 * 60_000).toISOString() };
const atDone = (selfie, over = {}) => state({ stage: 'done', session: PASSED, camera: 'on', selfie, ...over });

test('the first selfie asks them to set their spot and counts down to skipping it, with the camera said to be on for it', () => {
  const m = screenModel(atDone(startSelfie(null, 1000)), 19_000, PASSED_AT);
  assert.deepEqual(m.command, ['Set your selfie spot', '']);
  assert.equal(m.sub, 'Stand anywhere, facing the camera.');
  assert.deepEqual(m.phase, ['Selfie', 'yellow']);
  assert.deepEqual([m.meter.kind, m.meter.label, m.meter.value], ['count', 'Skips in', '0:42']);
  assert.equal(m.meter.p, 0.3);
  assert.equal(m.skip, true);
  assert.equal(m.cameraNote, '· for your selfie');
  assert.deepEqual(m.cam.selfie, { mark: null, reach: null, holding: false });
});

test('a later selfie shows the reference with rings as wide as the tolerance, and the hold fills while they keep still', () => {
  const selfie = { ...startSelfie(MARK, 0), hold: { sinceMs: 2000, mark: MARK } };
  const m = screenModel(atDone(selfie), 2600, PASSED_AT);
  assert.deepEqual(m.command, ['Find your spot', '']);
  assert.equal(m.sub, 'Head and shoulders on the dots.');
  assert.deepEqual([m.meter.kind, m.meter.label, m.meter.value], ['hold', 'Hold still', '0.4']);
  assert.equal(m.cam.hold, 0.6);
  assert.equal(m.cam.selfie.mark, MARK);
  assert.ok(Math.abs(m.cam.selfie.reach - 0.015) < 1e-9);
  assert.equal(m.cam.selfie.holding, true);
});

test('once the selfie is saved the Done screen says so, and so does the camera', () => {
  const m = screenModel(atDone({ ...startSelfie(null, 0), result: 'capture', saved: true }, { camera: 'off' }), 5000, PASSED_AT + 60_000);
  assert.deepEqual(m.command, ['Done', 'c']);
  assert.equal(m.sub, 'Selfie saved.');
  assert.deepEqual(m.phase, ['Waiting', 'amber']);
  assert.equal(m.meter.label, 'Re-check in');
  assert.equal(m.skip, false);
  assert.equal(m.cameraNote, '· selfie saved');
  assert.equal(m.cam.offNote, 'Only the selfie was saved');
  assert.equal(m.cam.selfie, null);
  const failed = screenModel(atDone({ ...startSelfie(null, 0), result: 'capture', saved: false }, { camera: 'off' }), 5000, PASSED_AT);
  assert.equal(failed.sub, "The selfie didn't save.");
  assert.equal(failed.cam.offNote, 'Nothing was saved');
});

test('a skipped selfie leaves the Done screen and the camera notes as they always were', () => {
  for (const result of ['skipped', 'timeout']) {
    const m = screenModel(atDone({ ...startSelfie(MARK, 0), result }, { camera: 'off' }), 60_000, PASSED_AT);
    assert.deepEqual([m.command, m.sub], [['Done', 'c'], "You're up."]);
    assert.equal(m.cameraNote, '· nothing was saved');
    assert.equal(m.cam.offNote, 'Nothing was saved');
  }
  assert.equal(screenModel(state(), 0, RING).cameraNote, '· nothing saved');
  assert.equal(screenModel(state(), 0, RING).skip, false);
});

const THOUGHT = { text: 'Look within.', author: 'Marcus Aurelius', work: 'Meditations', locator: 'Book 7, 59', translator: 'George Long' };
const QUOTED = { text: 'Look within.', author: 'Marcus Aurelius', source: 'Meditations, Book 7, 59 · tr. George Long' };

test('when they first stand, their plan shows in place of the thought, and the thought shows when there is none', () => {
  const stand = (over) => screenModel(state({ stage: 'thought', thought: THOUGHT, ...over }), 7000, RING).thought;
  assert.deepEqual(stand({ plan: 'Kettle on, then stretch' }), { text: 'Kettle on, then stretch', author: 'Your plan', source: '', progress: 0.5, secondsLeft: 7 });
  assert.equal(stand({ plan: 'Kettle on, then stretch', thought: null }).text, 'Kettle on, then stretch');
  assert.deepEqual(stand({ plan: null }), { ...QUOTED, progress: 0.5, secondsLeft: 7 });
  assert.equal(standLine(state({ plan: null, thought: null })), null);
});

test('after the pass the plan shows large with the thought under it; with no plan the done screen is as it was', () => {
  const passedAt = RING + 16 * 60_000;
  const session = { kind: 'morning', phase: 'passed', startedAt: new Date(RING).toISOString(), passedAt: new Date(passedAt).toISOString(), recheckDueAt: new Date(passedAt + 30 * 60_000).toISOString() };
  const done = (over) => screenModel(state({ stage: 'done', camera: 'off', session, thought: THOUGHT, ...over }), 0, passedAt + 60_000);
  assert.deepEqual(done({ plan: 'Kettle on, then stretch' }).plan, { text: 'Kettle on, then stretch', thought: QUOTED });
  assert.deepEqual(done({ plan: 'Kettle on, then stretch', thought: null }).plan, { text: 'Kettle on, then stretch', thought: null });
  assert.deepEqual(done({ plan: 'Kettle on, then stretch' }).command, ['Done', 'c']);
  assert.equal(done({ plan: null }).plan, null);
  assert.equal(screenModel(state({ plan: 'Kettle on, then stretch' }), 0, RING).plan, null);
});

test('the plan covers the camera, so with the selfie on it waits until the selfie is saved, skipped or timed out', () => {
  const plan = (selfie, over = {}) => screenModel(atDone(selfie, { plan: 'Kettle on, then stretch', selfieOn: true, ...over }), 5000, PASSED_AT).plan?.text ?? null;
  assert.equal(plan(null), null);
  assert.equal(plan(startSelfie(MARK, 0)), null);
  for (const end of [{ result: 'capture', saved: true }, { result: 'skipped' }, { result: 'timeout' }]) assert.equal(plan({ ...startSelfie(MARK, 0), ...end }, { camera: 'off' }), 'Kettle on, then stretch');
  assert.equal(plan(null, { selfieOn: false }), 'Kettle on, then stretch');
  assert.equal(plan(null, { session: { ...PASSED, kind: 'rehearsal' } }), 'Kettle on, then stretch');
});

test('quiet on the routine: the song reads quiet at 0, no volume meter, and a line says it stays so while they are on track', () => {
  const quiet = { on: true, why: 'up', idleSinceMs: 0 };
  const m = screenModel(state({ obs: { state: 'sitting' }, level: 0.7, quiet }), 0, RING);
  assert.deepEqual(m.song, { level: 0, mode: 'silent' });
  assert.equal(m.meter.kind, 'hold');
  assert.equal(m.quietNote, "Quiet while you're on track");
  const steady = screenModel(state({ steps: [{ type: 'makeBed' }], rs: startRoutine([{ type: 'makeBed' }], 0), quiet }), 0, RING);
  assert.equal(steady.meter.kind, 'none');
  assert.equal(screenModel(state({ darkSince: 0, quiet }), 6000, RING).meter.label, "Quiet while you're on track");
  assert.equal(screenModel(state({ stage: 'up', quiet }), 0, RING).song.mode, 'silent');
});

test('a song that came back says why: stopped for 3 min, or away longer than the washroom limit', () => {
  assert.equal(screenModel(state({ quiet: { on: false, why: 'stuck' } }), 0, RING).quietNote, 'Back on · you stopped for 3 min');
  assert.equal(screenModel(state({ quiet: { on: false, why: 'washroom' }, washroomMs: 25 * 60_000 }), 0, RING).quietNote, 'Back on · away over 25 min');
  assert.equal(screenModel(state({ quiet: { on: false, why: 'stuck' }, level: 1 }), 0, RING).song.mode, 'max');
});

test('no quiet line before they are up, after the routine, or while they are back in bed', () => {
  for (const stage of ['ring', 'up', 'thought', 'done']) assert.equal(screenModel(state({ stage, phrase: 'amber', quiet: { on: true, why: 'up', idleSinceMs: 0 } }), 0, RING).quietNote, '');
  assert.equal(screenModel(state(), 0, RING).quietNote, '');
  assert.equal(screenModel(state({ restarted: true, quiet: { on: false, why: 'lying' } }), 0, RING).quietNote, '');
});

test('the pilot exit shows while a real alarm or re-check rings, until 7 December, and never in a rehearsal', () => {
  const until = Date.parse('2026-12-07T00:00:00');
  assert.deepEqual(screenModel(state({ stage: 'ring', pilotOpen: false, stopPhrase: '' }), 0, RING).pilot, { open: false, phrase: '' });
  assert.ok(screenModel(state({ fallback: 'camera', phrase: 'amber' }), 0, RING).pilot);
  const recheck = { kind: 'recheck', phase: 'ringing', startedAt: new Date(RING).toISOString() };
  assert.ok(screenModel(state({ session: recheck, stage: 'escalated', steps: [], rs: null, recheck: startRecheck(0) }), 0, until - 1).pilot);
  assert.equal(screenModel(state(), 0, until).pilot, false);
  assert.equal(screenModel(state({ session: REHEARSAL }), 0, RING).pilot, false);
  assert.equal(screenModel(state({ stage: 'done' }), 0, RING).pilot, false);
  const stopped = { kind: 'morning', phase: 'stopped', startedAt: new Date(RING).toISOString() };
  assert.equal(screenModel(state({ stage: 'ended', session: stopped }), 0, RING).pilot, false);
});

const RECHECK = { kind: 'recheck', phase: 'ringing', startedAt: new Date(RING).toISOString() };
const ESCALATED = { ...RECHECK, escalatedAt: new Date(RING + 2 * 60_000).toISOString() };
// A re-check has no routine; `up` is how its look judged them up, or null.
const rechecking = (stage, up, over = {}) => state({ session: stage === 'quick' ? RECHECK : ESCALATED, stage, stageAt: 1000, steps: [], rs: null, recheck: { ...startRecheck(1000), up }, obs: { state: 'away' }, unsteadySince: 0, ...over });

test('the re-check first looks in its window: quick check, the song off, the live picture, and a countdown to the full screen', () => {
  const m = screenModel(rechecking('quick', null), 31_000, RING);
  assert.deepEqual(m.command, ['Quick check', '']);
  assert.equal(m.sub, 'Are you up? Stand in view.');
  assert.deepEqual(m.song, { level: 0, mode: 'off' });
  assert.deepEqual(m.phase, ['Re-check', 'yellow']);
  assert.deepEqual(m.meter, { kind: 'count', p: 30_000 / 120_000, value: '1:30', label: 'Rings in' });
  assert.deepEqual(m.rows, []);
  assert.equal(m.full, null);
  assert.equal(m.cam.on, true);
  assert.equal(m.typing, false);
  assert.equal(m.upButton, false);
});

test('once the quick check has them up it asks for the button, still counting down to the full screen', () => {
  for (const up of ['standing', 'bed empty']) {
    const m = screenModel(rechecking('quick', up), 61_000, RING);
    assert.deepEqual([m.command, m.sub], [["Press I'm up", ''], 'Click it, or press Enter.']);
    assert.equal(m.upButton, true);
    assert.deepEqual([m.meter.label, m.meter.value], ['Rings in', '1:00']);
    assert.deepEqual(m.song, { level: 0, mode: 'off' });
  }
});

test('with the camera down the quick check offers typing like any other stage, and no button', () => {
  const m = screenModel(rechecking('quick', 'standing', { camera: 'off', obs: null, fallback: 'camera', phrase: 'amber anchor' }), 0, RING);
  assert.deepEqual(m.command, ['Type the phrase', '']);
  assert.equal(m.meter.kind, 'none');
  assert.deepEqual(m.typing, { phrase: 'amber anchor', typedWords: 0, wrong: false });
  assert.equal(m.upButton, false);
});

test('a re-check rings from when it went full screen, so its song climbs from there', () => {
  assert.equal(ringTime(ESCALATED), RING + 2 * 60_000);
  assert.equal(ringTime(RECHECK), RING);
});

test('full screen, the re-check asks them to get up with the song climbing, and has no routine', () => {
  const m = screenModel(rechecking('escalated', null, { level: 0.6 }), 31_000, RING);
  assert.deepEqual([m.command, m.sub], [['Get up', ''], 'Stand in view. Gives up 06:40.']);
  assert.deepEqual(m.phase, ['Re-check', 'yellow']);
  assert.deepEqual([m.meter.kind, m.meter.label], ['volume', 'Louder until you stand']);
  assert.equal(m.song.mode, 'rising');
  assert.equal(m.full, null);
  assert.deepEqual(m.rows, []);
  assert.equal(m.upButton, false);
  const hidden = screenModel(rechecking('escalated', null, { obs: { state: 'sitting', legsHidden: true, blockedBy: 'chair' } }), 31_000, RING);
  assert.deepEqual(hidden.command, ['Move the chair aside', '']);
  assert.deepEqual(screenModel(rechecking('escalated', null, { darkSince: 0 }), 31_000, RING).command, ['Turn a light on', '']);
});

test('full screen, once they are seen up the song is quiet and the screen asks for the button', () => {
  const m = screenModel(rechecking('escalated', 'seen up', { obs: { state: 'standing' }, quiet: { on: true, why: 'up', idleSinceMs: 0 } }), 31_000, RING);
  assert.deepEqual([m.command, m.sub], [["Press I'm up", ''], 'Click it, or press Enter.']);
  assert.equal(m.upButton, true);
  assert.deepEqual(m.song, { level: 0, mode: 'silent' });
  assert.equal(m.meter.kind, 'none');
  assert.equal(m.quietNote, '');
  // Back in bed the button goes, and the song is back.
  const back = screenModel(rechecking('escalated', null, { obs: { state: 'lying' }, quiet: { on: false, why: 'lying' }, level: 1 }), 31_000, RING);
  assert.deepEqual([back.command[0], back.upButton, back.song.mode], ['Get up', false, 'max']);
});

test('the button is only ever offered by a re-check that is still looking', () => {
  const up = (over) => screenModel({ ...rechecking('quick', 'standing'), ...over }, 0, RING).upButton;
  assert.equal(up({}), true);
  for (const stage of ['ring', 'routine', 'done', 'ended']) assert.equal(up({ stage, session: { ...PASSED, kind: 'recheck' }, steps: STEPS, rs: startRoutine(STEPS, 0) }), false, stage);
  assert.equal(up({ recheck: null, stage: 'ring' }), false);
});

test('a step let go shows as skipped in the list, with no done stamp or done command', () => {
  const m = screenModel(state({ rs: { ...startRoutine(STEPS, 0), index: 1, letGo: [0] }, obs: { state: 'standing' }, unsteadySince: null }), 5000, RING);
  assert.deepEqual(m.rows.map((r) => r.state), ['skipped', 'now']);
  assert.equal(m.stamp, false);
  assert.deepEqual(m.command, ['Go to the washroom', '']);
  const done = screenModel(state({ stage: 'done', rs: { ...startRoutine(STEPS, 0), index: 2, letGo: [0], done: true } }), 5000, RING);
  assert.deepEqual(done.rows.map((r) => r.state), ['skipped', 'done']);
});

test('while the camera is recorded the screen says so beside the picture and in its status, and once it is off, that the recording stays', () => {
  const recording = { add() {}, stop() {} };
  const live = screenModel(state({ recording, recorded: true }), 0, RING);
  assert.equal(live.recordLine, 'Recording · stays on this laptop');
  assert.equal(live.cameraNote, '· recording');
  assert.equal(screenModel(state(), 0, RING).recordLine, '');
  // The warm-up's line under its small picture says it instead.
  const warming = screenModel(state({ session: WARMING, stage: 'countdown', recording, recorded: true }), 0, RING - 238_000);
  assert.deepEqual(warming.warmUp, { camera: 'Recording · stays on this laptop' });
  assert.equal(warming.recordLine, '');
  // Stopped part way, what it saved is still kept.
  const stopped = screenModel(state({ recorded: true }), 0, RING);
  assert.deepEqual([stopped.recordLine, stopped.cameraNote], ['', '· recording kept']);
  assert.deepEqual(screenModel(state({ session: WARMING, stage: 'countdown', recorded: true }), 0, RING - 238_000).warmUp, { camera: 'Camera on · recording kept' });
  const off = screenModel(state({ camera: 'off', recorded: true }), 0, RING);
  assert.equal(off.recordLine, '');
  assert.equal(off.cameraNote, '· recording kept');
  assert.equal(off.cam.offNote, 'The recording stays on this laptop');
  const selfie = screenModel(atDone({ ...startSelfie(null, 0), result: 'capture', saved: true }, { camera: 'off', recorded: true }), 5000, PASSED_AT + 60_000);
  assert.equal(selfie.cameraNote, '· selfie saved');
  assert.equal(selfie.cam.offNote, 'The selfie and the recording stay on this laptop');
});
