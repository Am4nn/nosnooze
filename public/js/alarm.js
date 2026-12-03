import { countdownLeft, ENDED, ringTime, screenModel } from './alarm-screen.js';
import { createView } from './alarm-view.js';
import { findCamera, frameLight, grabFrame, openCamera, stopStream } from './camera-access.js';
import { darkness, darkSince } from './camera-readings.js';
import { framePoints } from './framing.js';
import { isActive, isRehearsal } from './logic/active.js';
import { makePhrase, phraseMatches } from './logic/phrase.js';
import { seePeople, startPresence } from './logic/presence.js';
import { BED_SAMPLES, bedZone, bedZoneOrSeen, markMoved, smoothBed, washroomDoor } from './logic/room.js';
import { buildRoutine, hipsInBed, liesInBed, LYING_RESTART_MS, startRoutine, stepRoutine, swapForStretch } from './logic/routine.js';
import { FULL_VOLUME, nextVolume, QUIET_VOLUME, ringingVolume, roomQuiet, START_VOLUME, trackAbsence } from './logic/volume.js';
import { logErrors, pageLog } from './log.js';
import { playSongs } from './songs.js';

const HEARTBEAT_MS = 2000;
const PASS_RETRY_MS = 2000;
// Covers a camera that never opens or never sends its first frame, as well as one that stops.
const NO_FRAMES_MS = 5000;
// A model load that never settles must still end in the typing fallback, never in a song nobody can stop.
const INIT_TIMEOUT_MS = 60_000;
const UP_MS = 1500;
const THOUGHT_MS = 15_000;
const THOUGHT_VOLUME = 0.3;
const BED_RETRY_MS = 8000;
// The vision model starts loading two minutes before the ring. A loaded model still took about 16.5 s to answer on a new
// frame on this laptop, so the check waits this long ("Checking the bed") before it becomes a stretch.
const VISION_TIMEOUT_MS = 30_000;
// The model enlarges smaller pictures to its minimum anyway, so a bigger frame would only cost upload time.
const BED_FRAME_WIDTH = 960;
const LIGHT_EVERY_MS = 500;
// The order of the songs is a small local answer; one that doesn't come in time leaves the beep to wake them.
const QUEUE_TIMEOUT_MS = 5000;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const CAMERA_STAGES = ['countdown', 'ring', 'up', 'thought', 'routine'];
// Long enough to read how the alarm ended.
const CLOSE_AFTER_MS = 5000;
// The volume moves a little on most frames; the log follows it at this pace, and at once on a jump.
const VOLUME_LOG_MS = 10_000;
const VOLUME_LOG_JUMP = 0.1;
// A presence reading can flip on every frame; a line a second at most leaves room in the page's log limit for the rest.
const PRESENCE_LOG_MS = 1000;

const log = pageLog('alarm');
logErrors(log);
const view = createView();
const stepName = (step) => step.id ?? step.type;

async function call(method, path, body) {
  const res = await fetch(path, { method, headers: body ? JSON_HEADERS : {}, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}
// The server leaves soon after an alarm ends, so a request that finds it gone is expected, not an error.
const quietly = (promise) => promise.catch(() => null);

const alarm = {
  session: null,
  stage: 'ring',
  stageAt: 0,
  obs: null,
  points: null,
  unsteadySince: null,
  lyingSince: null,
  level: START_VOLUME,
  absence: { since: null, flipAt: null },
  thought: undefined,
  thoughtUsed: false,
  steps: [],
  rs: null,
  restarted: false,
  restartAt: -Infinity,
  restartTimes: [],
  countedAt: -Infinity,
  counted: null,
  bed: { pending: false, lastAt: -Infinity, answer: undefined, notMade: false },
  room: null,
  bedSeen: null,
  // They are taken to be in bed at the ring; a rehearsal starts by asking them to lie down. liveBed is the bed as the
  // detector sees it on any frame, the zone a phantom is judged in while the map has no bed to trust.
  presence: startPresence(true),
  liveBed: null,
  moveChecked: false,
  lightAt: -Infinity,
  darkSince: null,
  camera: 'starting',
  stream: null,
  perception: null,
  frameFresh: false,
  sawFrame: false,
  lastFrameAt: null,
  phrase: null,
  typed: '',
  fallback: null,
  lamp: false,
  name: '',
  sound: null,
  // Unknown until the server answers; null means it has no next alarm.
  nextAt: undefined,
  pageOpenedAt: Date.now(),
  // What the log was last told, so it hears only of changes.
  loggedPresence: null,
  loggedVolume: null,
};

function enter(stage, now) {
  alarm.stage = stage;
  alarm.stageAt = now;
  log.info('stage', { stage });
  if (stage === 'thought') alarm.thoughtUsed = true;
  if (stage === 'routine' && !alarm.rs) {
    alarm.rs = startRoutine(alarm.steps, now, alarm.lyingSince);
    if (!alarm.rs.done) log.info('step start', { step: stepName(alarm.rs.steps[0]) });
  }
  if (stage !== 'thought' && alarm.level < START_VOLUME) alarm.level = START_VOLUME;
}

function tone() {
  const ctx = new AudioContext();
  const level = ctx.createGain();
  const pulse = ctx.createGain();
  const beep = ctx.createOscillator();
  const rhythm = ctx.createOscillator();
  const depth = ctx.createGain();
  beep.frequency.value = 880;
  rhythm.type = 'square';
  rhythm.frequency.value = 2;
  pulse.gain.value = 0.5;
  depth.gain.value = 0.5;
  beep.connect(pulse).connect(level).connect(ctx.destination);
  rhythm.connect(depth).connect(pulse.gain);
  beep.start();
  rhythm.start();
  return { set: (v) => (level.gain.value = v), stop: () => ctx.close() };
}

async function songQueue() {
  try {
    const res = await fetch('/api/music/queue', { signal: AbortSignal.timeout(QUEUE_TIMEOUT_MS) });
    return res.ok ? (await res.json()).queue : [];
  } catch {
    return [];
  }
}

// The server hears how far each song got, so the next alarm carries on from there.
async function startSound() {
  const report = (song, atSec) => quietly(call('POST', '/api/music/played', { song, atSec, startedAt: alarm.session.startedAt }));
  const queue = await songQueue();
  log.info('songs', { count: queue.length });
  return playSongs(queue, { level: alarm.level, report, beep: tone, log });
}

function stopCamera() {
  if (alarm.stream) log.info('camera off');
  stopStream(alarm.stream);
  alarm.stream = null;
  alarm.perception = null;
  alarm.points = null;
  // A last "standing" from a dead camera must not keep the song quiet.
  alarm.obs = null;
  alarm.camera = 'off';
}

function watchFrames(video) {
  const seen = () => {
    alarm.lastFrameAt = performance.now();
    alarm.sawFrame = true;
    alarm.frameFresh = true;
    if (alarm.stream) video.requestVideoFrameCallback(seen);
  };
  video.requestVideoFrameCallback(seen);
}

// Each await can outlive a fallback that already turned the camera off, so each result is checked against that.
async function startCamera(match) {
  alarm.lastFrameAt = performance.now();
  try {
    const device = await findCamera(match);
    if (!device) throw new Error('no camera');
    const stream = await openCamera(device);
    if (alarm.camera === 'off') return stopStream(stream);
    alarm.stream = stream;
    log.info('camera on');
    stream.getVideoTracks()[0].addEventListener('ended', () => fallback('stalled', { why: 'camera gone' }));
    await view.attach(stream);
    if (alarm.camera === 'off') return;
    watchFrames(view.video);
  } catch (error) {
    return fallback('camera', { error: error.name, message: error.message });
  }
  const loadingFrom = performance.now();
  try {
    const { createPerception } = await import('./perception.js');
    const timeout = new Promise((resolve, reject) => setTimeout(() => reject(new Error('model load timed out')), INIT_TIMEOUT_MS));
    const perception = await Promise.race([createPerception(view.video), timeout]);
    if (alarm.camera === 'off') return;
    alarm.perception = perception;
    alarm.camera = 'on';
    log.info('perception', { engine: perception.engine, ms: Math.round(performance.now() - loadingFrom) });
  } catch (error) {
    fallback('model', { error: error.message });
  }
}

// `details` says what led to it, for the log.
function fallback(reason, details) {
  if (!CAMERA_STAGES.includes(alarm.stage)) return;
  log.warn('fallback', { reason, ...details });
  stopCamera();
  alarm.fallback = reason;
  alarm.phrase = makePhrase(Math.random);
  enter('typing', performance.now());
  view.entry.addEventListener('input', () => {
    alarm.typed = view.entry.value;
    if (phraseMatches(alarm.typed, alarm.phrase)) finish();
  });
  // Any key goes to the field, so you never have to find it first.
  addEventListener('keydown', () => view.entry.focus());
}

// Once per alarm the bed is checked against the detector's reference, only while the light is on and nobody lies in it,
// since a body under the covers changes the bed box. A move makes the routine distrust the map; the outlines themselves
// are refreshed in Camera setup, never here.
function checkForMove(person, objects) {
  if (alarm.darkSince !== null || (person && hipsInBed(person, alarm.room.bed))) return;
  alarm.bedSeen = smoothBed(alarm.bedSeen, objects);
  if (alarm.bedSeen.samples < BED_SAMPLES) return;
  alarm.moveChecked = true;
  const room = markMoved(alarm.room, alarm.bedSeen.box);
  if (room === alarm.room) return;
  alarm.room = room;
  quietly(call('PUT', '/api/room', room));
}

// Only what the presence reading concluded, never the body's points.
function logPresence({ state, up, bedMaybeTaken, legsHidden, blockedBy }, now) {
  const presence = { state, up, bedMaybeTaken, legsHidden, blockedBy };
  const key = JSON.stringify(presence);
  const last = alarm.loggedPresence;
  if (last && (key === last.key || now - last.at < PRESENCE_LOG_MS)) return;
  alarm.loggedPresence = { key, at: now };
  log.info('presence', presence);
}

function logVolume(level, now) {
  const last = alarm.loggedVolume;
  if (last && (level === last.level || (now - last.at < VOLUME_LOG_MS && Math.abs(level - last.level) <= VOLUME_LOG_JUMP))) return;
  alarm.loggedVolume = { level, at: now };
  log.info('volume', { percent: Math.round(level * 100) });
}

function observe(now) {
  const video = view.video;
  const { poses, objects, bedPoses } = alarm.perception.detect(now);
  const aspect = video.videoWidth / video.videoHeight;
  alarm.liveBed = smoothBed(alarm.liveBed, objects);
  const { tracker, ...seen } = seePeople(alarm.presence, poses, { aspect, bed: bedZoneOrSeen(alarm.room, alarm.liveBed), objects, bedPoses, nowMs: now });
  alarm.presence = tracker;
  logPresence(seen, now);
  if (alarm.room?.bed && alarm.room.bedDetected && !alarm.moveChecked) checkForMove(seen.person, objects);
  alarm.obs = { ...seen, objects, aspect, bed: bedZone(alarm.room), door: washroomDoor(alarm.room) };
  alarm.points = seen.person ? framePoints(seen.person, { w: video.videoWidth, h: video.videoHeight }) : null;
  if (alarm.stage === 'routine') stepOnce(now);
}

function stepOnce(now) {
  const before = alarm.rs;
  const rs = stepRoutine(before, { ...alarm.obs, bedMade: alarm.bed.answer }, now, Math.random);
  alarm.bed.answer = undefined;
  if (rs.restarts > before.restarts) {
    alarm.restarted = true;
    alarm.restartAt = now;
    alarm.level = FULL_VOLUME;
    alarm.restartTimes = [...alarm.restartTimes, Date.now()];
    log.info('restart', { step: stepName(before.steps[before.index]) });
  } else if (rs.index > before.index) {
    alarm.countedAt = now;
    alarm.counted = { done: before.steps[before.index], next: rs.steps[rs.index] };
    alarm.bed.notMade = false;
    log.info('step pass', { step: stepName(before.steps[before.index]) });
  }
  // A pass, a restart and a step swapped for a stretch all put a new step in front of them.
  if (!rs.done && rs.steps[rs.index] !== before.steps[before.index]) log.info('step start', { step: stepName(rs.steps[rs.index]) });
  // Where they really leave and come back, kept as numbers, shows whether the mapped washroom door is right.
  if (rs.trip !== before.trip) quietly(call('POST', '/api/room/trips', { exit: rs.trip.exit, back: rs.trip.back }));
  if (rs.skipped.length > before.skipped.length) {
    log.info('step skipped', { step: rs.skipped.at(-1) });
    quietly(call('POST', '/api/routine/skipped', { step: rs.skipped.at(-1) }));
  }
  if (alarm.obs.state === 'standing') alarm.restarted = false;
  alarm.rs = rs;
  if (rs.done) return void finish();
  if (rs.wantsBedCheck && !alarm.bed.pending && now - alarm.bed.lastAt >= BED_RETRY_MS) checkBed();
}

// A bed check the vision model cannot answer becomes one more stretch rather than a step they can never pass.
async function checkBed() {
  alarm.bed.pending = true;
  alarm.bed.lastAt = performance.now();
  try {
    const res = await fetch('/api/vision', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ imageBase64: grabFrame(view.video, Math.min(view.video.videoWidth, BED_FRAME_WIDTH)).imageBase64 }), signal: AbortSignal.timeout(VISION_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`vision ${res.status}`);
    const { bedMade } = await res.json();
    log.info('bed check', { bedMade, ms: Math.round(performance.now() - alarm.bed.lastAt) });
    alarm.bed.answer = bedMade;
    alarm.bed.notMade = bedMade === false;
  } catch (error) {
    log.warn('bed check failed', { error: error.message });
    if (alarm.rs && !alarm.rs.done && alarm.rs.steps[alarm.rs.index].type === 'makeBed') alarm.rs = swapForStretch(alarm.rs, performance.now(), Math.random);
  } finally {
    alarm.bed.pending = false;
  }
}

async function finish() {
  if (alarm.stage === 'done') return;
  enter('done', performance.now());
  stopCamera();
  alarm.sound?.stop();
  // The pass has to reach the server, or it keeps the morning ringing; it is retried until it does. A refusal means
  // another session took this one's place, and that one opens a page of its own.
  for (;;) {
    const res = await fetch('/api/alarm/pass', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ startedAt: alarm.session.startedAt }) }).catch(() => null);
    if (res?.ok) return void settle(await res.json());
    if (res?.status === 409) return void window.close();
    await new Promise((resolve) => setTimeout(resolve, PASS_RETRY_MS));
  }
}

// Esc ends a rehearsal at any point; a real alarm still needs the stop phrase, and the server checks which this is.
addEventListener('keydown', async (event) => {
  if (event.key !== 'Escape' || !isRehearsal(alarm.session)) return;
  const session = await quietly(call('POST', '/api/alarm/rehearse/end', { startedAt: alarm.session.startedAt }));
  if (session) settle(session);
});

// The alarm ended on the server side: passed here, stopped with the phrase, or a re-check that gave up. Once nothing
// is left to come, the full-screen window closes; a morning waiting for its re-check stays up with the countdown.
async function settle(session) {
  alarm.session = session;
  if (!ENDED.includes(alarm.stage)) {
    stopCamera();
    alarm.sound?.stop();
    enter('ended', performance.now());
  }
  if (!isActive(session)) setTimeout(() => window.close(), CLOSE_AFTER_MS);
  const next = await quietly(call('GET', '/api/next'));
  if (next) alarm.nextAt = next.at ? Date.parse(next.at) : null;
}

// The server opens the alarm again when it stays hidden, since a minimized page cannot see them get up.
async function heartbeat() {
  const session = await quietly(call('POST', '/api/alarm/heartbeat', { hidden: document.hidden }));
  if (session && session.phase !== 'ringing' && alarm.stage !== 'done') settle(session);
}

// A page waiting for the re-check sends no beats, so it asks how the session stands: a stop made in Settings or the
// tray has to reach it. A server that is gone has nothing left to run, so the page closes then too. Until the pass has
// landed the page waits for it instead.
async function watchWait() {
  if (alarm.session?.phase !== 'passed' || !isActive(alarm.session)) return;
  const session = await quietly(call('GET', '/api/alarm'));
  if (!session) window.close();
  else if (!isActive(session)) settle(session);
}

function advance(now, dt) {
  if (alarm.stage === 'countdown' && countdownLeft(alarm.session, Date.now()) === 0) enter('ring', now);
  const ringing = alarm.stage !== 'countdown' && !ENDED.includes(alarm.stage);
  const state = alarm.obs?.state;
  alarm.unsteadySince = state === 'standing' ? null : alarm.unsteadySince ?? now;
  alarm.lyingSince = liesInBed(state, alarm.obs?.person, alarm.obs?.bed) ? alarm.lyingSince ?? now : null;
  // Darkness hides the user as well as an empty room does, and a sleeper under the covers can look like nobody, so only a
  // lit picture with nobody in it and nothing in the bed counts, from the ring on.
  alarm.absence = trackAbsence(alarm.absence, ringing && state === 'away' && !alarm.obs.bedMaybeTaken && alarm.darkSince === null, now);
  const elapsed = now - alarm.stageAt;
  if (alarm.stage === 'ring' && alarm.obs?.up) {
    enter('up', now);
    if (alarm.thought === undefined) {
      alarm.thought = null;
      quietly(call('GET', '/api/thought')).then((thought) => (alarm.thought = thought));
    }
  } else if ((alarm.stage === 'up' || alarm.stage === 'thought') && alarm.lyingSince !== null && now - alarm.lyingSince >= LYING_RESTART_MS) {
    // Back in bed after getting up is a restart like any other, judged the same way, and the thought has had its turn.
    alarm.thoughtUsed = true;
    enter('routine', now);
    stepOnce(now);
  } else if (alarm.stage === 'up' && elapsed >= UP_MS) {
    enter(alarm.thought && !alarm.thoughtUsed ? 'thought' : 'routine', now);
  } else if (alarm.stage === 'thought' && elapsed >= THOUGHT_MS) {
    enter('routine', now);
  }
  if (alarm.stage === 'thought') alarm.level = THOUGHT_VOLUME;
  else if (ringing) alarm.level = nextVolume(alarm.level, state === 'standing', dt);
  if (!alarm.sound) return;
  const level = roomQuiet(alarm.absence, now) ? QUIET_VOLUME : alarm.level;
  alarm.sound.set(level);
  logVolume(level, now);
}

// Same rule as a camera that stops: what a hidden page saw last must not keep the song quiet. Back in front, the camera
// gets a fresh chance to send before it counts as stalled.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) alarm.obs = null;
  else if (alarm.lastFrameAt !== null) alarm.lastFrameAt = performance.now();
});

let lastAt = performance.now();
function frame() {
  // Scheduled first, so that one bad frame can never stop the alarm loop. A hidden page gets no animation
  // frames, but an audible one keeps its timers.
  if (document.hidden) setTimeout(frame, 50);
  else requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(now - lastAt, 100);
  lastAt = now;
  const stalled = alarm.camera !== 'off' && alarm.lastFrameAt !== null && !document.hidden && now - alarm.lastFrameAt > NO_FRAMES_MS;
  if (stalled) fallback(alarm.sawFrame ? 'stalled' : 'camera', { frameGapMs: Math.round(now - alarm.lastFrameAt) });
  // A camera that sends only darkness cannot see them stand, so it first asks for a light, then gives way to typing. As on
  // a real morning, the dark is timed from the ring, not from a rehearsal's countdown.
  if (alarm.stream && alarm.sawFrame && !document.hidden && alarm.stage !== 'countdown' && now - alarm.lightAt >= LIGHT_EVERY_MS) {
    alarm.lightAt = now;
    alarm.darkSince = darkSince(alarm.darkSince, frameLight(view.video), now);
    if (darkness(alarm.darkSince, now) === 'fallback') fallback('dark');
  }
  if (alarm.perception && alarm.frameFresh && !document.hidden) {
    alarm.frameFresh = false;
    try {
      observe(now);
    } catch (error) {
      fallback('model', { error: error.message });
    }
  }
  advance(now, dt);
  view.render(screenModel(alarm, now, Date.now()), now);
}

const session = await quietly(call('GET', '/api/alarm'));
alarm.session = session;
log.info('open', { kind: session?.kind ?? null, phase: session?.phase ?? null });
setInterval(() => (ENDED.includes(alarm.stage) ? watchWait() : heartbeat()), HEARTBEAT_MS);
if (session?.phase === 'ringing') {
  alarm.steps = buildRoutine(session.kind, Math.random);
  const countdownMs = countdownLeft(session, Date.now());
  alarm.level = ringingVolume(Date.now() - ringTime(session));
  if (session.kind === 'recheck') enter('routine', performance.now());
  else if (countdownMs > 0) enter('countdown', performance.now());
  // A rehearsal's song waits for the end of its countdown; the camera starts at once, so it is ready by then.
  setTimeout(() => startSound().then((sound) => {
    alarm.sound = sound;
    if (ENDED.includes(alarm.stage)) sound.stop();
  }), countdownMs);
  heartbeat();
  const [settings, room] = await Promise.all([quietly(call('GET', '/api/settings')), quietly(call('GET', '/api/room'))]);
  alarm.lamp = Boolean(settings?.lampPort);
  alarm.name = settings?.name ?? '';
  alarm.room = room;
  startCamera(settings?.cameraMatch ?? '');
} else {
  alarm.camera = 'off';
  await settle(session);
}
requestAnimationFrame(frame);
