// What the alarm screen shows for a moment of the alarm: pure, so every state can be checked without a browser.
import { darkness } from './camera-readings.js';
import { humanDate } from './clock.js';
import { isRehearsal, ringAt } from './logic/active.js';
import { ANSWER_WITHIN_MS } from './logic/quick-check.js';
import { DRINK_MS, liesInBed, SQUAT_TARGET, squatting, tripCounted, WASHROOM_AWAY_MS } from './logic/routine.js';
import { matchReach, SELFIE_HOLD_MS, SELFIE_TIMEOUT_MS } from './logic/selfie.js';
import { FULL_VOLUME, QUIET_VOLUME, roomQuiet } from './logic/volume.js';

const THOUGHT_PROGRESS_MS = 14_000;
const BAND_MS = 2000;
const STAMP_MS = 700;
const COUNTED_MS = 1200;
// One stray frame must not flip the screen, so a change of posture has to last this long before it shows.
const SETTLE_MS = 1000;
const MINUTE = 60_000;
// The server gives a re-check up after this long.
const RECHECK_GIVE_UP_MS = 10 * MINUTE;
const LABELLED_WAIT_MS = 10 * MINUTE;
export const KNEES = [25, 26];

const TASKS = {
  drink: { name: 'Water', pose: 'drink', command: 'Drink water', sub: 'Cup or bottle to your mouth.' },
  makeBed: { name: 'Bed', pose: 'makeBed', command: 'Make the bed', sub: 'Then come back to the desk.' },
  washroom: { name: 'Washroom', pose: 'walk', command: 'Go to the washroom', sub: 'Three minutes away, then back here.' },
  squats: { name: 'Squats', pose: 'squat', command: `${SQUAT_TARGET} squats`, sub: 'Down and up, knees in view.' },
};
const FALLBACK_REASONS = { camera: "The camera didn't open.", stalled: 'The camera stopped sending.', model: "The camera AI didn't start.", dark: 'Too dark to see you.' };
const NO_METER = { kind: 'none' };
// A camera that drops off the laptop can take a minute or two to come back, so the count shows it is still being tried.
// A dark room keeps its camera on, so there is nothing to try again.
function fallbackLine({ fallback, retries }) {
  if (fallback === 'dark') return FALLBACK_REASONS.dark;
  const tries = retries === 0 ? '…' : ` · ${retries} ${retries === 1 ? 'try' : 'tries'} so far`;
  return `${FALLBACK_REASONS[fallback]} Trying again${tries}`;
}
// Nothing is asked of them before the ring, so a camera down during a countdown is typed for only once it rings; it is
// tried again meanwhile.
const typing = (alarm) => Boolean(alarm.fallback) && alarm.stage !== 'countdown';
// The re-check's one way through while the camera can judge: it shows only while they count as up.
export const upButton = (alarm) => ['quick', 'escalated'].includes(alarm.stage) && Boolean(alarm.recheck?.up) && !typing(alarm);
const PRESS_UP = { command: ["Press I'm up", ''], sub: 'Click it, or press Enter.' };
const QUIET_LINE = "Quiet while nobody's here";
const ON_TRACK_LINE = "Quiet while you're on track";
const RECORDING_LINE = 'Recording · stays on this laptop';
// Lying down brings the song back with the restart screen, which says so itself.
const backLine = ({ quiet, washroomMs }) => ({ stuck: 'Back on · you stopped for 3 min', washroom: `Back on · away over ${washroomMs / MINUTE} min` })[quiet.why];
// An early way out with the stop phrase for the first days of real mornings, while the routine is still new; it is to
// be removed once they are over. It is a way out of the ring, so the warm-up before it has none.
const PILOT_EXIT_UNTIL = new Date(2026, 11, 7).getTime();
export const ENDED = ['done', 'ended'];
// Every kind but the re-check runs the morning: the ring, the thought and the whole routine.
const runsMorning = (session) => Boolean(session) && session.kind !== 'recheck';
// A re-check rings once it goes full screen.
export const ringTime = (session) => Date.parse(session.escalatedAt ?? ringAt(session));
// Only a session given its ring time counts down, so a morning started at or after its time rings at once even if the
// clock has jumped.
export const countdownLeft = (session, wallMs) => (session.ringsAt ? Math.max(0, Date.parse(session.ringsAt) - wallMs) : 0);

export const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const mmss = (ms) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function songState(alarm, now) {
  if (ENDED.includes(alarm.stage) || ['countdown', 'quick'].includes(alarm.stage)) return { level: 0, mode: 'off' };
  if (alarm.quiet?.on) return { level: 0, mode: 'silent' };
  if (roomQuiet(alarm.absence, now)) return { level: QUIET_VOLUME, mode: 'quiet' };
  if (alarm.level >= FULL_VOLUME) return { level: alarm.level, mode: 'max' };
  const rising = alarm.obs?.state !== 'standing' && !squatting(alarm.rs, alarm.obs?.state);
  return { level: alarm.level, mode: rising ? 'rising' : 'steady' };
}

function volumeMeter(alarm, song) {
  const max = song.mode === 'max';
  const rising = alarm.fallback ? 'Louder until it matches' : 'Louder until you stand';
  const label = { quiet: QUIET_LINE, silent: ON_TRACK_LINE }[song.mode] ?? (max ? 'Full volume' : rising);
  return { kind: 'volume', p: song.level, value: String(Math.round(song.level * 100)), unit: '%', label, red: max };
}

const isDark = (alarm, now) => alarm.camera !== 'off' && darkness(alarm.darkSince, now) !== 'lit';
// Knees hidden in the picture are behind something, not out of frame, so they never ask them to step back.
const kneesOut = (alarm) => alarm.obs?.state === 'sitting' && !alarm.obs.legsHidden && alarm.points !== null && !KNEES.every((i) => alarm.points[i].visible);
const settled = (alarm, now) => alarm.unsteadySince !== null && now - alarm.unsteadySince >= SETTLE_MS;

function personTag(alarm, now) {
  if (alarm.obs && liesInBed(alarm.obs.state, alarm.obs.person, alarm.obs.bed)) return ['In bed', alarm.restarted ? 'red' : 'amber', 'bed'];
  if (kneesOut(alarm)) return ['Too close', 'amber', 'eye'];
  if (alarm.stage === 'up') return ['Up', '', 'person'];
  if (alarm.stage === 'routine' && alarm.rs?.heldMs > 0 && now - alarm.countedAt >= COUNTED_MS) return ['Holding', 'yellow', 'clock'];
  return ['You', '', 'person'];
}

function rows(alarm) {
  if (alarm.fallback) return [];
  const rs = alarm.rs;
  return alarm.steps.map((step, i) => {
    const { name, pose } = TASKS[(rs?.steps[i] ?? step).type];
    if (rs?.letGo.includes(i)) return { name, pose, state: 'skipped' };
    if (alarm.stage === 'done' || (rs && i < rs.index)) return { name, pose, state: 'done' };
    if (rs && i === rs.index) return { name, pose, state: alarm.restarted ? 'again' : 'now' };
    return { name, pose, state: 'next' };
  });
}

// For when they are not standing fully in view during a step that needs it. `cue` names the voice guide's line for it.
function guidance(alarm) {
  if (alarm.obs?.blockedBy === 'chair') return { command: ['Move the chair aside', ''], sub: "It's hiding your legs.", cue: 'legsHidden' };
  if (alarm.obs?.legsHidden) return { command: ["Something's hiding your legs", ''], sub: 'Move it aside, or step out from behind it.', cue: 'legsHidden' };
  if (kneesOut(alarm)) return { command: ['Step back', ''], sub: 'I need to see your knees.', cue: 'kneesOut' };
  if (alarm.obs?.state === 'away' || !alarm.obs) return { command: ['Step into view', ''], sub: 'Stand where I can see all of you.', cue: 'stepIntoView' };
  return { command: ['Stand up', ''], sub: 'Stand where I can see your knees.' };
}

const holdMeter = (heldMs, holdMs, label) => ({ kind: 'hold', p: heldMs / holdMs, value: ((holdMs - heldMs) / 1000).toFixed(1), unit: 's', label });

function routineScreen(alarm, now, song) {
  const rs = alarm.rs;
  const step = rs.steps[rs.index];
  const info = TASKS[step.type];
  const screen = { command: [info.command, ''], sub: info.sub, meter: ['steady', 'silent'].includes(song.mode) ? NO_METER : volumeMeter(alarm, song) };
  if (isDark(alarm, now)) return { ...screen, command: ['Turn a light on', ''], sub: "I can't see you in the dark.", meter: volumeMeter(alarm, song) };
  if (alarm.restarted) return { ...screen, command: ['Get up', 'r'], sub: 'Full volume until you stand.', meter: volumeMeter(alarm, song) };
  if (now - alarm.countedAt < COUNTED_MS) {
    return { ...screen, command: [`${TASKS[alarm.counted.done.type].name} done`, 'c'], sub: `Next: ${TASKS[alarm.counted.next.type].name.toLowerCase()}.`, meter: NO_METER };
  }
  if (step.type === 'drink') return settled(alarm, now) ? { ...screen, ...guidance(alarm) } : { ...screen, meter: holdMeter(rs.heldMs, DRINK_MS, 'Drinking') };
  if (step.type === 'squats') return { ...screen, meter: { kind: 'hold', p: rs.squats.count / step.target, value: String(rs.squats.count), unit: `/ ${step.target}`, label: 'Squats' } };
  if (step.type === 'makeBed') {
    if (alarm.bed.pending) return { ...screen, command: ['Checking the bed', ''], sub: 'Stay at the desk.', meter: { kind: 'work', label: 'Looking at the bed' }, cue: 'checkingBed' };
    return alarm.bed.notMade ? { ...screen, command: ['Fix the bed', ''], sub: 'Walk over to it, then come back.', cue: 'fixBed' } : screen;
  }
  if (rs.awaySinceMs !== null) {
    const away = now - rs.awaySinceMs;
    const left = WASHROOM_AWAY_MS - away;
    return { ...screen, meter: { kind: 'count', p: Math.min(1, away / WASHROOM_AWAY_MS), value: mmss(left), label: left > 0 ? 'Stay away' : 'Come back to the desk' } };
  }
  if (tripCounted(rs)) return { ...screen, command: ['Stand up to finish', ''], sub: 'The trip counted.', cue: 'welcomeBack' };
  if (rs.awayMs !== null && rs.awayMs < WASHROOM_AWAY_MS) return { ...screen, sub: 'Too quick. Three minutes away.', cue: 'tooQuick' };
  if (rs.awayMs !== null && !rs.trip.through) return { ...screen, sub: 'Not the washroom door. Go again.', cue: 'wrongDoor' };
  return screen;
}

// Full screen the song does the waking: they are asked to get up until they count as up, then for the button.
function escalatedScreen(alarm, now, song) {
  const meter = ['steady', 'silent'].includes(song.mode) ? NO_METER : volumeMeter(alarm, song);
  if (alarm.recheck.up) return { ...PRESS_UP, meter };
  if (isDark(alarm, now)) return { command: ['Turn a light on', ''], sub: "I can't see you in the dark.", meter: volumeMeter(alarm, song) };
  // Hidden legs keep them from counting as up, so the screen says why.
  if (alarm.obs?.legsHidden) return { ...guidance(alarm), meter };
  return { command: ['Get up', ''], sub: `Stand in view. Gives up ${hhmm(Date.parse(alarm.session.startedAt) + RECHECK_GIVE_UP_MS)}.`, meter };
}

// The selfie waits on the Done screen until it is taken or skipped.
const selfieRunning = (alarm) => alarm.selfie?.result === null;
// A real morning with the switch on ends in a selfie, which starts only once the pass has landed.
const selfieAhead = (alarm) => alarm.selfieOn && !isRehearsal(alarm.session) && !alarm.selfie?.result;

// Saved is unknown until the photo has reached the server, and stays so when it was skipped.
function doneSub(selfie) {
  if (selfie?.saved === undefined) return "You're up.";
  return selfie.saved ? 'Selfie saved.' : "The selfie didn't save.";
}

function selfieScreen({ selfie }, now) {
  const first = { command: ['Set your selfie spot', ''], sub: 'Stand anywhere, facing the camera.' };
  const later = { command: ['Find your spot', ''], sub: 'Head and shoulders on the dots.' };
  const waited = now - selfie.startedAt;
  const meter = selfie.hold
    ? holdMeter(now - selfie.hold.sinceMs, SELFIE_HOLD_MS, 'Hold still')
    : { kind: 'count', p: Math.min(1, waited / SELFIE_TIMEOUT_MS), value: mmss(SELFIE_TIMEOUT_MS - waited), label: 'Skips in' };
  return { ...(selfie.mark ? later : first), meter, phase: ['Selfie', 'yellow'] };
}

// While the pass is still on its way the session reads ringing, but the screen already says done. A stop or give-up
// after the pass is how the session ended, so it reads before the pass does.
function endedScreen(alarm, now, wallMs) {
  const session = alarm.session;
  const next = alarm.nextAt ? `Next alarm ${humanDate(new Date(alarm.nextAt))}.` : alarm.nextAt === null ? 'No alarm is set.' : '';
  const finished = { meter: NO_METER, phase: ['Finished', ''] };
  if (session?.phase === 'stopped') {
    return isRehearsal(session) ? { ...finished, command: ['Rehearsal over', 'c'], sub: 'Your real alarm is unchanged.' } : { ...finished, command: ['Stopped', 'c'], sub: 'Stopped with the stop phrase.' };
  }
  if (session?.phase === 'gaveUp') return { ...finished, command: ['Re-check over', 'c'], sub: 'It stops after 10 minutes.' };
  if (alarm.stage === 'done' || session?.phase === 'passed') {
    if (session.kind === 'recheck') return { ...finished, command: ['All done', 'c'], sub: next };
    if (selfieRunning(alarm)) return selfieScreen(alarm, now);
    const waiting = { command: ['Done', 'c'], sub: doneSub(alarm.selfie), meter: NO_METER, phase: ['Waiting', 'amber'] };
    if (!session.recheckDueAt) return waiting;
    const due = Date.parse(session.recheckDueAt);
    const from = Date.parse(session.passedAt);
    return { ...waiting, meter: { kind: 'count', p: Math.min(1, (wallMs - from) / (due - from)), value: mmss(due - wallMs), label: 'Re-check in' } };
  }
  return { ...finished, command: ['No alarm', 'c'], sub: next };
}

function timeline(alarm) {
  const session = alarm.session;
  if (!session) return { origin: alarm.pageOpenedAt, nodes: [], restarts: [], wait: null };
  const start = ringTime(session);
  const passed = session.passedAt ? Date.parse(session.passedAt) : null;
  if (session.kind === 'recheck') {
    const node = passed ? { at: start, label: `Passed ${hhmm(passed)}`, kind: '' } : { at: start, label: `Re-check ${hhmm(start)}`, kind: 'now' };
    return { origin: start, nodes: [node], restarts: [], wait: null };
  }
  const nodes = [{ at: start, label: `Ring ${hhmm(start)}`, kind: '' }];
  let wait = null;
  if (passed) {
    const due = Date.parse(session.recheckDueAt);
    nodes.push({ at: passed, label: `Done ${hhmm(passed)}`, kind: '' }, { at: due, label: `Re-check ${hhmm(due)}`, kind: 'next' });
    // A wait as short as a rehearsal's has no room for its label between the times on the hour-long line.
    if (due - passed >= LABELLED_WAIT_MS) wait = { at: (passed + due) / 2, label: `${Math.round((due - passed) / MINUTE)} min` };
  }
  return { origin: start, nodes, restarts: alarm.restartTimes, wait };
}

function stageScreen(alarm, now, wallMs, song) {
  const ringing = { phase: runsMorning(alarm.session) ? ['Ringing', 'amber'] : ['Re-check', 'yellow'], meter: volumeMeter(alarm, song) };
  // Typing stands in for a camera that is down, at whatever stage the alarm is in, until the camera is back. Before the
  // song starts there is no volume to show.
  if (typing(alarm)) return { ...ringing, command: ['Type the phrase', ''], sub: fallbackLine(alarm), meter: song.mode === 'off' ? NO_METER : ringing.meter };
  switch (alarm.stage) {
    case 'countdown':
    case 'ring':
    case 'up':
    case 'thought':
      return { ...ringing, command: ['Get up', ''], sub: '' };
    // The re-check's first look, in a normal window with the song off, counts down to when it rings full screen.
    case 'quick': {
      const looked = now - alarm.stageAt;
      const meter = { kind: 'count', p: Math.min(1, looked / ANSWER_WITHIN_MS), value: mmss(ANSWER_WITHIN_MS - looked), label: 'Rings in' };
      return { ...ringing, ...(alarm.recheck.up ? PRESS_UP : { command: ['Quick check', ''], sub: 'Are you up? Stand in view.' }), meter };
    }
    case 'escalated':
      return { ...ringing, ...escalatedScreen(alarm, now, song) };
    case 'routine':
      return { ...routineScreen(alarm, now, song), phase: alarm.restarted ? ['Restart', 'red'] : ['Routine', 'yellow'] };
    default:
      return endedScreen(alarm, now, wallMs);
  }
}

// Whole words typed right so far, and whether the typing has left the phrase.
function typedProgress(input, phrase) {
  const typed = input.trimStart().toLowerCase().replace(/\s+/g, ' ');
  const words = typed.split(' ');
  const wanted = phrase.split(' ');
  let typedWords = 0;
  while (typedWords < words.length - 1 && words[typedWords] === wanted[typedWords]) typedWords++;
  return { typedWords, wrong: !phrase.startsWith(typed) };
}

// A recording that stopped part way keeps what it had saved.
const recordNote = (alarm) => (alarm.recording ? 'recording' : alarm.recorded ? 'recording kept' : 'nothing saved');

function warmUpCamera(alarm) {
  if (alarm.camera === 'on') return alarm.recording ? RECORDING_LINE : `Camera on · ${recordNote(alarm)}`;
  return alarm.fallback ? 'Camera not ready · retrying' : 'Camera starting…';
}

function ringLines(alarm, now, wallMs, song) {
  if (alarm.stage === 'countdown') {
    const left = mmss(countdownLeft(alarm.session, wallMs));
    return isRehearsal(alarm.session) ? ["Rehearsal · go lie in bed like you're asleep.", `Starts in ${left}`, ''] : [`Alarm ${hhmm(ringTime(alarm.session))}`, `Rings in ${left}`, 'c'];
  }
  if (alarm.stage === 'up') return ['Up.', alarm.name ? `Good morning, ${alarm.name}.` : 'Good.', 'c'];
  if (isDark(alarm, now)) return ['Too dark to see you.', 'Turn a light on.', ''];
  // Up but unseen standing: the ring goes on until they are, so it says why.
  if (alarm.obs?.legsHidden) return [alarm.obs.blockedBy === 'chair' ? 'The chair is hiding your legs.' : "Something's hiding your legs.", 'Move it aside.', ''];
  return [song.mode === 'quiet' ? `${QUIET_LINE}.` : 'You set this.', 'Get up.', ''];
}

function sourceLine({ work, locator, translator }) {
  return [[work, locator].filter(Boolean).join(', '), translator && `tr. ${translator}`].filter(Boolean).join(' · ');
}

const quoted = (thought) => (thought ? { text: thought.text, author: thought.author ?? '', source: sourceLine(thought) } : null);

// What shows when they first stand: the plan they wrote the night before, in place of the thought.
export const standLine = (alarm) => (alarm.plan ? { text: alarm.plan, author: 'Your plan', source: '' } : quoted(alarm.thought));

function offNote(selfieSaved, recorded) {
  if (recorded) return selfieSaved ? 'The selfie and the recording stay on this laptop' : 'The recording stays on this laptop';
  return selfieSaved ? 'Only the selfie was saved' : 'Nothing was saved';
}

// `now` is the page's monotonic clock that the routine runs on; `wallMs` is the time of day. `recording` is set while the
// camera is being recorded, and `recorded` once it has been.
export function screenModel(alarm, now, wallMs) {
  const song = songState(alarm, now);
  const screen = stageScreen(alarm, now, wallMs, song);
  const elapsed = now - alarm.stageAt;
  const thinking = alarm.stage === 'thought';
  const line = thinking ? standLine(alarm) : null;
  const live = alarm.camera !== 'off';
  // Only the routine's steps and the selfie are held.
  const holding = screen.meter.kind === 'hold';
  const selfie = selfieRunning(alarm) ? alarm.selfie : null;
  const saved = alarm.selfie?.saved === true;
  const warmUp = alarm.stage === 'countdown' && !isRehearsal(alarm.session) && { camera: warmUpCamera(alarm) };
  return {
    ...screen,
    full: runsMorning(alarm.session) && !typing(alarm) && ['countdown', 'ring', 'up', 'thought'].includes(alarm.stage) ? (thinking || alarm.stage === 'countdown' ? alarm.stage : 'ring') : null,
    ring: ringLines(alarm, now, wallMs, song),
    // A morning's warm-up shows its camera small, with a line on whether it is ready yet.
    warmUp,
    // Said beside the picture whenever it is being recorded; the warm-up's own line says it there.
    recordLine: alarm.recording && !warmUp ? RECORDING_LINE : '',
    thought: line && {
      ...line,
      progress: Math.min(1, elapsed / THOUGHT_PROGRESS_MS),
      secondsLeft: Math.max(0, Math.ceil((THOUGHT_PROGRESS_MS - elapsed) / 1000)),
    },
    // Once they are done, the plan is shown large, and the thought it took the place of moves under it. It covers the
    // camera, so it waits for the selfie.
    plan: alarm.stage === 'done' && alarm.plan && !selfieAhead(alarm) ? { text: alarm.plan, thought: quoted(alarm.thought) } : null,
    clock: hhmm(wallMs),
    rehearsal: isRehearsal(alarm.session),
    song,
    lamp: alarm.lamp,
    camera: alarm.camera,
    cameraNote: live ? `· ${selfie ? 'for your selfie' : recordNote(alarm)}` : saved ? '· selfie saved' : alarm.recorded ? '· recording kept' : '· nothing was saved',
    skip: Boolean(selfie),
    band: alarm.stage === 'routine' && now - alarm.restartAt < BAND_MS,
    stamp: alarm.stage === 'routine' && now - alarm.countedAt < STAMP_MS,
    rows: rows(alarm),
    upButton: upButton(alarm),
    timeline: timeline(alarm),
    typing: typing(alarm) && { phrase: alarm.phrase, ...typedProgress(alarm.typed, alarm.phrase) },
    // The voice guide's line for what the screen asks beyond the step itself: a hint, the bed check, the washroom trip.
    cue: screen.cue ?? null,
    quietNote: (alarm.stage === 'routine' && !alarm.restarted && alarm.quiet && (alarm.quiet.on ? ON_TRACK_LINE : backLine(alarm))) || '',
    pilot: alarm.session?.phase === 'ringing' && !isRehearsal(alarm.session) && !['countdown', ...ENDED].includes(alarm.stage) && wallMs < PILOT_EXIT_UNTIL && { open: alarm.pilotOpen, phrase: alarm.stopPhrase },
    cam: {
      on: live,
      starting: alarm.camera === 'starting',
      points: alarm.points,
      tag: alarm.points ? personTag(alarm, now) : null,
      hold: holding ? screen.meter.p : 0,
      kneesOut: live && kneesOut(alarm),
      empty: alarm.camera === 'on' && alarm.obs?.state === 'away' && settled(alarm, now) && !isDark(alarm, now),
      offNote: offNote(saved, alarm.recorded),
      selfie: selfie && { mark: selfie.mark, reach: selfie.mark && matchReach(selfie.mark), holding: Boolean(selfie.hold) },
    },
  };
}
