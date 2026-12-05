import { countdownLeft, ENDED, ringTime, screenModel, standLine, upButton } from './alarm-screen.js';
import { createView } from './alarm-view.js';
import { findCamera, frameLight, grabFrame, loadPerception, openCamera, stopStream } from './camera-access.js';
import { darkness, darkSince } from './camera-readings.js';
import { framePoints } from './framing.js';
import { isRehearsal, ringAt } from './logic/active.js';
import { frameGap, retryDelay, steadyFor, steadySince } from './logic/camera-watch.js';
import { dateKey } from './logic/next-alarm.js';
import { makePhrase, phraseMatches } from './logic/phrase.js';
import { seePeople, startPresence } from './logic/presence.js';
import { escalatedCheck, quickCheck, startRecheck } from './logic/quick-check.js';
import { quietStep, startQuiet } from './logic/quiet.js';
import { frameLine, roomLine } from './logic/recording.js';
import { BED_SAMPLES, bedZone, bedZoneOrSeen, markMoved, smoothBed, washroomDoor } from './logic/room.js';
import { buildRoutine, hipsInBed, liesInBed, LYING_RESTART_MS, MAX_FRAME_GAP_MS, resumeRoutine, routineProgress, squatting, startRoutine, stepRoutine } from './logic/routine.js';
import { markFrom, selfieStep, startSelfie } from './logic/selfie.js';
import { voiceStep } from './logic/voice.js';
import { FULL_VOLUME, nextVolume, QUIET_VOLUME, ringingVolume, roomQuiet, START_VOLUME, trackAbsence, upVolume } from './logic/volume.js';
import { logErrors, pageLog } from './log.js';
import { startRecording } from './recorder.js';
import { playSongs } from './songs.js';
import { createVoice, FADE_MS } from './voice-player.js';

const HEARTBEAT_MS = 2000;
const PASS_RETRY_MS = 2000;
// A model load that never settles must still end in the typing fallback, never in a song nobody can stop.
const INIT_TIMEOUT_MS = 60_000;
const LAG_TICK_MS = 250;
const HEALTH_EVERY_MS = 10_000;
const MB = 1024 * 1024;
const UP_MS = 1500;
const DEFAULT_RISE_MS = 60_000;
const THOUGHT_MS = 15_000;
const DEFAULT_WASHROOM_MS = 40 * 60_000;
const BED_RETRY_MS = 8000;
// The vision model starts loading five minutes before the ring. A loaded model still took about 16.5 s to answer on a new
// frame on this laptop, so the check waits this long ("Checking the bed") before the step is let go.
const VISION_TIMEOUT_MS = 30_000;
// The model enlarges smaller pictures to its minimum anyway, so a bigger frame would only cost upload time.
const BED_FRAME_WIDTH = 960;
const LIGHT_EVERY_MS = 500;
// The order of the songs is a small local answer; one that doesn't come in time leaves the beep to wake them.
const QUEUE_TIMEOUT_MS = 5000;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const CAMERA_STAGES = ['countdown', 'ring', 'quick', 'escalated', 'up', 'thought', 'routine'];
// Long enough to read how the alarm ended.
const CLOSE_AFTER_MS = 5000;
// The volume moves a little on most frames; the log follows it at this pace, and at once on a jump.
const VOLUME_LOG_MS = 10_000;
const VOLUME_LOG_JUMP = 0.1;
// A presence reading can flip on every frame; a line a second at most leaves room in the page's log limit for the rest.
const PRESENCE_LOG_MS = 1000;
const SELFIE_QUALITY = 0.85;

const log = pageLog('alarm');
logErrors(log);
const view = createView();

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
  // What the song plays at: the level, faded out under a voice line.
  heard: 0,
  riseMs: DEFAULT_RISE_MS,
  // Null until they are first up; then whether the song is quiet while they are on track, and why it is not.
  quiet: null,
  washroomMs: DEFAULT_WASHROOM_MS,
  absence: { since: null, flipAt: null },
  thought: undefined,
  thoughtUsed: false,
  // The plan written the night before, if any: it shows in place of the thought, then on the Done screen.
  plan: null,
  steps: [],
  // Squats join the steps only once the settings are in, so the steps are not worth keeping before then; a re-check has
  // none to keep.
  stepsSettled: false,
  rs: null,
  // On a page opened again while the alarm rings, the progress its routine carries on from; lying back in bed drops it.
  resume: null,
  // How a re-check judges them, from its first look on, and whether that look has asked to go full screen.
  recheck: null,
  escalating: false,
  restarted: false,
  restartAt: -Infinity,
  restartTimes: [],
  // How the morning went, sent with the pass for its record: when they first stood, and each task of the run that finished.
  upAt: null,
  tasks: [],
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
  // The camera named in the settings, for each try at opening it.
  cameraMatch: '',
  // Counts the tries at opening the camera; stopping it ends the one under way.
  attempt: 0,
  stream: null,
  perception: null,
  // The model loading or loaded. One serves the page through camera restarts, since it reads the video element.
  model: null,
  // Whether the settings ask for the camera to be recorded; the recording under way, with its clock, the room it last
  // wrote down and the models' last results, so a frame they had nothing new for is written as such; whether the
  // server has kept any of this page's recording; and the session whose recording has ended for good, refused, failing
  // or broken, so a camera opened again does not start it over.
  recordOn: false,
  recording: null,
  recorded: false,
  recordEndedFor: null,
  frameFresh: false,
  sawFrame: false,
  lastFrameAt: null,
  // When the frames now arriving began to come without a break, and since when the track has been muted.
  steadySince: null,
  mutedSince: null,
  phrase: null,
  typed: '',
  // Why the camera is down, while it is: typing stands in until it is back. It is tried again at retryAt.
  fallback: null,
  retryAt: 0,
  retries: 0,
  pilotOpen: false,
  stopPhrase: '',
  lamp: false,
  name: '',
  selfieOn: false,
  // The Done screen's selfie once it has started: selfieStep's state, and then whether the photo was saved.
  selfie: null,
  sound: null,
  // The voice guide, when it is on: its player, what it followed of the alarm on the last frame, and when the line in force
  // is due again.
  voice: null,
  said: { seen: {}, repeatAt: 0 },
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
  if (stage === 'quick' || stage === 'escalated') alarm.recheck = startRecheck(now);
  if (stage === 'routine' && !alarm.rs) {
    alarm.rs = resumeRoutine(alarm.resume, now, Date.now(), alarm.lyingSince) ?? startRoutine(alarm.steps, now, alarm.lyingSince);
    if (!alarm.rs.done) log.info('step start', { step: alarm.rs.steps[alarm.rs.index].type });
  }
  // Once it is over there is no camera left to wait for, and nothing more to record: a selfie is never in a recording.
  if (ENDED.includes(stage)) {
    alarm.fallback = null;
    stopRecording();
  }
}

// The log hears when the song goes quiet or comes back, and why.
function setQuiet(quiet) {
  const was = alarm.quiet;
  alarm.quiet = quiet;
  if (quiet.on !== was?.on || (!quiet.on && quiet.why !== was.why)) log.info('quiet', { on: quiet.on, reason: quiet.why });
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

// The server hears how far each song got, so the next alarm carries on from there. The sound starts silent and rises with
// the frames, so it never starts over a voice line. An alarm that ended while the songs were looked up stops it at once.
async function startSound() {
  const report = (song, atSec) => quietly(call('POST', '/api/music/played', { song, atSec, startedAt: alarm.session.startedAt }));
  const queue = await songQueue();
  log.info('songs', { count: queue.length });
  alarm.sound = playSongs(queue, { level: 0, report, beep: tone, log });
  if (ENDED.includes(alarm.stage)) alarm.sound.stop();
}

// A timer due every LAG_TICK_MS that fires late shows the page itself was held up. The largest delay since the last
// camera frame tells a pause in the page from a silent camera; the largest in each health window goes to the log.
const lag = { tickAt: performance.now(), sinceFrame: 0, window: 0 };
setInterval(() => {
  const now = performance.now();
  const late = now - lag.tickAt - LAG_TICK_MS;
  lag.sinceFrame = Math.max(lag.sinceFrame, late);
  lag.window = Math.max(lag.window, late);
  lag.tickAt = now;
}, LAG_TICK_MS);
// A delay still under way counts too: after a pause the camera's frames can come in before this timer does.
const lagNow = (now) => Math.max(lag.sinceFrame, now - lag.tickAt - LAG_TICK_MS);

// While the camera is meant to be on, the log hears every HEALTH_EVERY_MS how fast frames came and were read, how late
// the page ran, the track's state and the page's memory: numbers only, enough to tell what stalled a camera.
const health = { from: performance.now(), frames: 0, detects: 0, detectMs: 0, detectMaxMs: 0 };
setInterval(() => {
  const now = performance.now();
  const track = alarm.stream?.getVideoTracks()[0];
  if (CAMERA_STAGES.includes(alarm.stage) || alarm.selfie?.result === null) {
    log.info('camera health', {
      fps: Math.round((health.frames * 10_000) / (now - health.from)) / 10,
      detectMeanMs: health.detects ? Math.round(health.detectMs / health.detects) : null,
      detectMaxMs: Math.round(health.detectMaxMs),
      lagMs: Math.round(lag.window),
      track: track?.readyState ?? null,
      muted: track?.muted ?? null,
      video: `${view.video.videoWidth}x${view.video.videoHeight}`,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / MB) : null,
    });
  }
  Object.assign(health, { from: now, frames: 0, detects: 0, detectMs: 0, detectMaxMs: 0 });
  lag.window = 0;
}, HEALTH_EVERY_MS);

function stopRecording() {
  alarm.recording?.stop();
  alarm.recording = null;
}

// The camera of every alarm session is recorded while the switch is on, from when it opens until it stops or the alarm
// ends.
function record() {
  const offset = Date.now() - performance.now() - Date.parse(alarm.session.startedAt);
  const clock = (now) => Math.round(now + offset);
  const recording = startRecording({
    video: view.video,
    startedAt: alarm.session.startedAt,
    clock,
    log,
    onKept: () => (alarm.recorded = true),
    onEnded: (deleted) => {
      alarm.recordEndedFor = alarm.session.startedAt;
      if (alarm.recording?.stop === recording.stop) alarm.recording = null;
      if (deleted) alarm.recorded = false;
    },
  });
  alarm.recording = { ...recording, clock, room: undefined, results: null };
}

// A recording that fails ends there, and never takes the camera or the alarm with it.
function recordSafely(step) {
  try {
    step();
  } catch (error) {
    log.warn('recording failed', { error: error.name });
    alarm.recordEndedFor = alarm.session.startedAt;
    stopRecording();
  }
}

// The room's outlines go in once, and again whenever the alarm changes them.
function recordFrame(now, results, seen) {
  const { recording, room } = alarm;
  const t = recording.clock(now);
  if (recording.room !== room) {
    recording.room = room;
    recording.add(roomLine(t, { bed: bedZone(room), door: washroomDoor(room) }));
  }
  const size = [view.video.videoWidth, view.video.videoHeight];
  recording.add(frameLine(t, { stage: alarm.stage, size, results, again: results === recording.results, presence: seen }));
  recording.results = results;
}

function stopCamera() {
  if (alarm.stream) log.info('camera off');
  stopRecording();
  stopStream(alarm.stream);
  alarm.stream = null;
  alarm.attempt += 1;
  alarm.points = null;
  // A last "standing" from a dead camera must not keep the song quiet.
  alarm.obs = null;
  alarm.camera = 'off';
  alarm.mutedSince = null;
}

// Counts only the frames of the stream it was started for, so a camera opened again never has two of these running.
function watchFrames(video, stream) {
  const seen = () => {
    if (alarm.stream !== stream) return;
    const now = performance.now();
    alarm.steadySince = steadySince(alarm.steadySince, alarm.lastFrameAt, now);
    // A gap the page was held up in can end before the alarm loop gets to see it, so it is logged as it ends.
    if (frameGap(now - alarm.lastFrameAt, lagNow(now), 0) === 'page-pause') frameStall('page-pause', now);
    alarm.lastFrameAt = now;
    lag.sinceFrame = 0;
    health.frames += 1;
    alarm.sawFrame = true;
    alarm.frameFresh = true;
    video.requestVideoFrameCallback(seen);
  };
  video.requestVideoFrameCallback(seen);
}

// One model for the page; a load that failed is tried afresh next time.
function loadModel() {
  if (!alarm.model) {
    const loadingFrom = performance.now();
    alarm.model = loadPerception(view.video, INIT_TIMEOUT_MS).then((perception) => {
      alarm.perception = perception;
      log.info('perception', { engine: perception.engine, ms: Math.round(performance.now() - loadingFrom) });
    }, (error) => {
      alarm.model = null;
      throw error;
    });
  }
  return alarm.model;
}

// A model that failed is let go, so the next try loads a fresh one. A broken one may not close cleanly; it goes either way.
function dropModel() {
  try {
    alarm.perception?.close();
  } catch {}
  alarm.perception = null;
  alarm.model = null;
}

// One try at the camera and its model, resolving to why it failed, or to null. Each await can outlive a stop that ended
// this try, so each result is checked against that.
async function startCamera() {
  const attempt = ++alarm.attempt;
  const ended = () => attempt !== alarm.attempt;
  alarm.camera = 'starting';
  alarm.lastFrameAt = performance.now();
  alarm.steadySince = null;
  try {
    const device = await findCamera(alarm.cameraMatch);
    if (!device) throw new Error('no camera');
    const stream = await openCamera(device);
    if (ended()) {
      stopStream(stream);
      return 'stopped';
    }
    alarm.stream = stream;
    log.info('camera on');
    const track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => ended() || frameStall('track-ended', performance.now()));
    track.addEventListener('mute', () => (alarm.mutedSince = performance.now()));
    track.addEventListener('unmute', () => (alarm.mutedSince = null));
    await view.attach(stream);
    if (ended()) return 'stopped';
    watchFrames(view.video, stream);
    if (alarm.recordOn && CAMERA_STAGES.includes(alarm.stage) && alarm.recordEndedFor !== alarm.session.startedAt) recordSafely(record);
  } catch (error) {
    if (ended()) return 'stopped';
    fallback('camera', { error: error.name, message: error.message });
    return error.message;
  }
  try {
    await loadModel();
  } catch (error) {
    if (ended()) return 'stopped';
    // The loader names a slow load or a failed one; what failed underneath is what the log needs.
    const why = error.cause?.message ?? error.message;
    fallback('model', { error: why });
    return why;
  }
  return null;
}

// The camera is down: typing stands in, and the camera is tried again while the alarm rings. `details` says what led to
// it, for the log.
function fallback(reason, details) {
  if (alarm.selfie?.result === null) return void endSelfie(reason);
  if (!CAMERA_STAGES.includes(alarm.stage)) return;
  if (reason !== alarm.fallback) log.warn('fallback', { reason, ...details });
  lookAfresh();
  // Quiet rests on the camera seeing them; without it the song climbs again, from where a ring starts.
  if (alarm.quiet?.on) log.info('quiet', { on: false, reason: 'fallback' });
  alarm.quiet = null;
  alarm.level = Math.max(alarm.level, START_VOLUME);
  // Darkness is no fault of the camera: it stays on, so it sees the light come back, and its light never blinks.
  if (reason !== 'dark') stopCamera();
  alarm.fallback = reason;
  alarm.retryAt = performance.now() + retryDelay(reason);
  alarm.phrase ??= makePhrase(Math.random);
  if (reason === 'model') dropModel();
}

async function retryCamera() {
  const attempt = ++alarm.retries;
  const error = await startCamera();
  log.info('camera retry', { attempt, ok: !error, ...(error && { error }) });
}

// A camera that dropped off the laptop is tried again the moment the laptop sees a camera come or go, not at the next
// timed try.
navigator.mediaDevices.addEventListener('devicechange', () => {
  if (alarm.fallback === 'camera' || alarm.fallback === 'stalled') alarm.retryAt = 0;
});

// Frames steady again, with a lit room after a dark one: the camera takes over from typing, at the stage the alarm is in.
function cameraReady() {
  alarm.camera = 'on';
  if (!alarm.fallback) return;
  log.info('camera back', { reason: alarm.fallback, retries: alarm.retries });
  alarm.fallback = null;
  lookAfresh();
  alarm.retries = 0;
}

// Each gap is logged with what it was. A pause in the page starts the gap over; a silent or ended camera is stopped.
function frameStall(kind, now) {
  const fields = { kind, gapMs: Math.round(now - alarm.lastFrameAt), lagMs: Math.round(lagNow(now)) };
  if (kind !== 'page-pause') {
    log.warn('camera stall', fields);
    return void fallback(alarm.sawFrame ? 'stalled' : 'camera');
  }
  log.info('camera stall', fields);
  alarm.lastFrameAt = now;
  lag.sinceFrame = 0;
  if (alarm.mutedSince !== null) alarm.mutedSince = now;
}

// A camera that sends only darkness cannot see them stand, so it first asks for a light, then gives way to typing. The
// dark is timed from the ring, not from a countdown before it, while they lie in a dark room. A camera just opened is
// judged once its frames are steady, so the dark frames it starts with while its exposure settles never count.
function watchCamera(now) {
  if (alarm.camera !== 'off' && alarm.lastFrameAt !== null) {
    const kind = frameGap(now - alarm.lastFrameAt, lagNow(now), alarm.mutedSince === null ? 0 : now - alarm.mutedSince);
    if (kind) frameStall(kind, now);
  }
  const steady = alarm.stream !== null && steadyFor(alarm.steadySince, alarm.lastFrameAt, now);
  if (steady && alarm.stage !== 'countdown' && now - alarm.lightAt >= LIGHT_EVERY_MS) {
    alarm.lightAt = now;
    alarm.darkSince = darkSince(alarm.darkSince, frameLight(view.video), now);
    if (darkness(alarm.darkSince, now) === 'fallback' && alarm.fallback !== 'dark') fallback('dark');
  }
  if (steady && alarm.camera === 'starting' && alarm.perception && (alarm.fallback !== 'dark' || alarm.darkSince === null)) cameraReady();
  // A dark room keeps its camera on: the light coming back is what ends the typing.
  if (alarm.fallback === 'dark' && alarm.camera === 'on' && alarm.darkSince === null) cameraReady();
  if (alarm.fallback && alarm.camera === 'off' && now >= alarm.retryAt) retryCamera();
}

// Typing passes whenever it stands in for the camera. Any key goes to the field, so you never have to find it first.
view.entry.addEventListener('input', () => {
  alarm.typed = view.entry.value;
  if (phraseMatches(alarm.typed, alarm.phrase)) finish();
});
addEventListener('keydown', () => view.entry.focus());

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
function logPresence({ state, unseenInBed, up, bedMaybeTaken, legsHidden, blockedBy }, now) {
  const presence = { state, unseenInBed, up, bedMaybeTaken, legsHidden, blockedBy };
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
  const detectFrom = performance.now();
  const results = alarm.perception.detect(now);
  const { poses, objects, bedPoses } = results;
  const detectMs = performance.now() - detectFrom;
  health.detects += 1;
  health.detectMs += detectMs;
  health.detectMaxMs = Math.max(health.detectMaxMs, detectMs);
  const aspect = video.videoWidth / video.videoHeight;
  alarm.liveBed = smoothBed(alarm.liveBed, objects);
  const { tracker, ...seen } = seePeople(alarm.presence, poses, { aspect, bed: bedZoneOrSeen(alarm.room, alarm.liveBed), objects, bedPoses, nowMs: now });
  alarm.presence = tracker;
  logPresence(seen, now);
  if (alarm.recording) recordSafely(() => recordFrame(now, results, seen));
  if (alarm.room?.bed && alarm.room.bedDetected && !alarm.moveChecked) checkForMove(seen.person, objects);
  alarm.obs = { ...seen, objects, aspect, bed: bedZone(alarm.room), door: washroomDoor(alarm.room) };
  // Someone taken to be in bed without being seen there is not drawn.
  alarm.points = seen.person && !seen.unseenInBed ? framePoints(seen.person, { w: video.videoWidth, h: video.videoHeight }) : null;
  if (alarm.stage === 'routine') stepOnce(now);
}

function stepOnce(now) {
  const before = alarm.rs;
  const rs = stepRoutine(before, { ...alarm.obs, bedMade: alarm.bed.answer }, now);
  alarm.bed.answer = undefined;
  if (rs.restarts > before.restarts) {
    alarm.restarted = true;
    alarm.restartAt = now;
    alarm.level = FULL_VOLUME;
    alarm.restartTimes = [...alarm.restartTimes, Date.now()];
    alarm.tasks = [];
    log.info('restart', { step: before.steps[before.index].type });
  } else if (rs.index > before.index) {
    alarm.bed.notMade = false;
    // A step let go is neither shown nor kept as done; the notes below have it.
    if (rs.letGo.length === before.letGo.length) {
      alarm.countedAt = now;
      alarm.counted = { done: before.steps[before.index], next: rs.steps[rs.index] };
      alarm.tasks = [...alarm.tasks, { type: before.steps[before.index].type, ms: Math.round(now - before.stepStartedMs) }];
      log.info('step pass', { step: before.steps[before.index].type });
    }
  }
  if (rs.squats.count > before.squats.count) log.info('squat', { count: rs.squats.count });
  // A pass, a restart and a step let go all put a new step in front of them.
  if (!rs.done && rs.steps[rs.index] !== before.steps[before.index]) log.info('step start', { step: rs.steps[rs.index].type });
  // Where they really leave and come back, kept as numbers, shows whether the mapped washroom door is right.
  if (rs.trip !== before.trip) quietly(call('POST', '/api/room/trips', { exit: rs.trip.exit, back: rs.trip.back }));
  if (rs.skipped.length > before.skipped.length) {
    log.info('step skipped', { step: rs.skipped.at(-1) });
    quietly(call('POST', '/api/routine/skipped', { step: rs.skipped.at(-1) }));
  }
  if (alarm.obs.state === 'standing') alarm.restarted = false;
  alarm.rs = rs;
  if (rs.done) return void finish();
  if (alarm.quiet) setQuiet(quietStep(alarm.quiet, before, rs, now, alarm.washroomMs));
  if (rs.wantsBedCheck && !alarm.bed.pending && now - alarm.bed.lastAt >= BED_RETRY_MS) checkBed();
}

// A bed check the vision model cannot answer lets the step go rather than hold them at a step they can never pass.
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
    alarm.bed.answer = null;
  } finally {
    alarm.bed.pending = false;
  }
}

// A real morning with the switch on ends in a selfie, so its camera stays on through the pass.
const wantsSelfie = (session) => alarm.selfieOn && !isRehearsal(session) && session?.kind !== 'recheck';

// Taken only once the server has the pass, so a selfie is always of a morning that is done. A camera that fell back to
// typing has nothing to take it with, and a list that can't be read skips it rather than set a new spot over the old one.
async function beginSelfie() {
  const list = alarm.camera === 'off' ? null : await quietly(call('GET', '/api/selfies'));
  if (alarm.selfie) return;
  alarm.selfie = startSelfie(list?.mark ?? null, performance.now());
  if (alarm.camera === 'off') endSelfie('no camera');
  else if (!list) endSelfie('no list');
  else log.info('selfie start', { first: !list.mark });
}

// Even with a re-check still to come the window goes, so none stays open waiting: the re-check opens one of its own.
const closeSoon = () => setTimeout(() => window.close(), CLOSE_AFTER_MS);

// However the selfie ends, the camera goes off with it, and the window closes after the Done screen.
function endSelfie(why) {
  if (alarm.selfie?.result === null) {
    alarm.selfie = { ...alarm.selfie, result: why };
    log.info('selfie skipped', { why, date: dateKey(new Date(ringAt(alarm.session))) });
  }
  stopCamera();
  closeSoon();
}

// The frame just observed is the one drawn, at the camera's own size, and the camera is off before it is sent.
async function takeSelfie() {
  const video = view.video;
  const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext('2d').drawImage(video, 0, 0);
  const jpeg = canvas.toDataURL('image/jpeg', SELFIE_QUALITY).split(',')[1];
  const first = alarm.selfie.mark ? {} : { reference: true, mark: markFrom(alarm.obs.person, alarm.obs.aspect) };
  stopCamera();
  const res = await fetch('/api/selfies', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ jpeg, ...first }) }).catch(() => null);
  alarm.selfie = { ...alarm.selfie, saved: Boolean(res?.ok) };
  if (!res?.ok) log.warn('selfie not saved', { status: res?.status ?? null });
  closeSoon();
}

// The bed the presence reading uses, so hips anywhere near it never count as out of bed.
function stepSelfie(now) {
  const obs = alarm.obs && { ...alarm.obs, bed: bedZoneOrSeen(alarm.room, alarm.liveBed) };
  const step = selfieStep(alarm.selfie, obs, now);
  if (step.result === 'timeout') return void endSelfie('timeout');
  alarm.selfie = step;
  if (step.result === 'capture') takeSelfie();
}

async function finish() {
  if (alarm.stage === 'done') return;
  enter('done', performance.now());
  if (!wantsSelfie(alarm.session) || alarm.camera !== 'on') stopCamera();
  alarm.sound?.stop();
  // The pass has to reach the server, or it keeps the morning ringing; it is retried until it does. A refusal means
  // another session took this one's place, and that one opens a page of its own.
  for (;;) {
    const res = await fetch('/api/alarm/pass', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ startedAt: alarm.session.startedAt, upAt: alarm.upAt, tasks: alarm.tasks }) }).catch(() => null);
    if (res?.ok) return void settle(await res.json());
    if (res?.status === 409) return void window.close();
    await new Promise((resolve) => setTimeout(resolve, PASS_RETRY_MS));
  }
}

view.skip.addEventListener('click', () => endSelfie('skipped'));
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && alarm.selfie?.result === null) endSelfie('skipped');
});

// Esc ends a rehearsal at any point; a real alarm still needs the stop phrase, and the server checks which this is.
addEventListener('keydown', async (event) => {
  if (event.key !== 'Escape' || !isRehearsal(alarm.session)) return;
  const session = await quietly(call('POST', '/api/alarm/rehearse/end', { startedAt: alarm.session.startedAt }));
  if (session) settle(session);
});

// The pilot exit takes the stop phrase, as Settings' emergency stop does, and ends the session the same way.
view.pilot.addEventListener('click', async () => {
  alarm.pilotOpen = !alarm.pilotOpen;
  if (!alarm.pilotOpen) return;
  log.info('pilot exit open');
  alarm.stopPhrase ||= (await quietly(call('GET', '/api/stop-phrase')))?.phrase ?? '';
});
view.pilotEntry.addEventListener('keydown', (event) => {
  // What is typed here is the phrase, never one of the alarm's own keys.
  event.stopPropagation();
  if (event.key === 'Escape') alarm.pilotOpen = false;
});
view.pilotEntry.addEventListener('input', async () => {
  if (!alarm.stopPhrase || !phraseMatches(view.pilotEntry.value, alarm.stopPhrase)) return;
  const session = await quietly(call('POST', '/api/alarm/stop', { phrase: view.pilotEntry.value }));
  if (!session) return;
  log.info('pilot exit stop', { stage: alarm.stage });
  settle(session);
});

// The alarm ended on the server side: passed here, stopped with the phrase, or a re-check that gave up. The window
// closes once the Done screen and any selfie have had their moment.
async function settle(session) {
  alarm.session = session;
  if (!ENDED.includes(alarm.stage)) {
    stopCamera();
    alarm.sound?.stop();
    enter('ended', performance.now());
  }
  if (alarm.stage === 'done' && session.phase === 'passed' && wantsSelfie(session)) beginSelfie();
  else endSelfie('ended');
  const next = await quietly(call('GET', '/api/next'));
  if (next) alarm.nextAt = next.at ? Date.parse(next.at) : null;
}

// The server keeps how far the routine got, so a page opened again carries on from there. Nothing that goes wrong with it
// may cost the beat. Until the steps are settled it sends nothing, and the server keeps what it has.
function currentProgress() {
  if (!alarm.stepsSettled) return null;
  try {
    return routineProgress(alarm.rs, alarm, performance.now(), Date.now());
  } catch {
    return null;
  }
}

// The server opens the alarm again when it stays hidden, since a minimized page cannot see them get up.
async function heartbeat() {
  const session = await quietly(call('POST', '/api/alarm/heartbeat', { hidden: document.hidden, startedAt: alarm.session?.startedAt, progress: currentProgress() }));
  if (session && session.phase !== 'ringing' && alarm.stage !== 'done') settle(session);
}

// The ring proper: a re-check full screen, or a countdown, and the song. The song of a rehearsal, or of a morning warming
// up, starts as its countdown hands over to the ring; the camera starts at once, so it is ready by then.
function ring() {
  if (alarm.session.kind === 'recheck') enter('escalated', performance.now());
  else if (countdownLeft(alarm.session, Date.now()) > 0) return void enter('countdown', performance.now());
  startSound();
}

// Back in bed, or no click in time: the server takes the re-check full screen, which closes this window first.
// A window the server answered without closing gives way to the full-screen one all the same; one that could not reach
// the server rings here, climbing from where a ring starts.
async function escalate(why) {
  alarm.escalating = true;
  const session = await quietly(call('POST', '/api/alarm/escalate', { startedAt: alarm.session.startedAt }));
  if (alarm.stage !== 'quick') return;
  if (session) return void window.close();
  alarm.level = START_VOLUME;
  ring();
}

// The re-check judges the latest frame while it is recent; with the camera down there is nothing to judge. The log hears
// whenever they start or stop counting as up.
function lookAgain(check, now) {
  const recent = alarm.camera === 'on' && alarm.obs && now - alarm.lastFrameAt <= MAX_FRAME_GAP_MS;
  const seen = recent ? { ...alarm.obs, bed: bedZoneOrSeen(alarm.room, alarm.liveBed), lit: alarm.darkSince === null } : null;
  const next = check(alarm.recheck, seen, now);
  if (next.up !== alarm.recheck.up) log.info('recheck', { up: next.up });
  alarm.recheck = next;
}

function lookQuickly(now) {
  lookAgain(quickCheck, now);
  const { decision, why } = alarm.recheck;
  if (!decision) return;
  log.info('quick check', { decision, why });
  escalate(why);
}

// Full screen the song plays until they are up and goes quiet once they are. It comes back if they lie in bed again,
// nobody is seen for a while, or the button waits too long; only being seen up afresh quiets it again.
function lookEscalated(now) {
  lookAgain(escalatedCheck, now);
  const { up, songBack } = alarm.recheck;
  if (songBack && alarm.quiet?.on) setQuiet({ on: false, why: songBack });
  else if (up && !songBack && !alarm.quiet?.on) setQuiet(startQuiet(now));
}

// Typing standing in, or a camera just back, has not seen them up: the re-check looks afresh, on the clock it started.
function lookAfresh() {
  if (['quick', 'escalated'].includes(alarm.stage)) alarm.recheck = startRecheck(alarm.recheck.startedMs);
}

// A click only passes while the button shows, so never from bed.
view.upButton.addEventListener('click', () => {
  if (!upButton(alarm)) return;
  log.info('up button', { up: alarm.recheck.up });
  finish();
});

function advance(now, dt) {
  // The song starts with the ring screen, on the one clock, so a clock set right after a wake can't split them.
  if (alarm.stage === 'countdown' && countdownLeft(alarm.session, Date.now()) === 0) {
    enter('ring', now);
    startSound();
  }
  const ringing = alarm.stage !== 'countdown' && !ENDED.includes(alarm.stage);
  const state = alarm.obs?.state;
  alarm.unsteadySince = state === 'standing' ? null : alarm.unsteadySince ?? now;
  alarm.lyingSince = liesInBed(state, alarm.obs?.person, alarm.obs?.bed) ? alarm.lyingSince ?? now : null;
  // Back in bed restarts the routine from its first step, on a page opened again as on the one it took over from.
  if (alarm.stage === 'ring' && alarm.resume && alarm.lyingSince !== null && now - alarm.lyingSince >= LYING_RESTART_MS) {
    alarm.resume = null;
    alarm.tasks = [];
    log.info('resume dropped');
  }
  // Darkness hides the user as well as an empty room does, and a sleeper under the covers can look like nobody, so only a
  // lit picture with nobody in it and nothing in the bed counts, from the ring on.
  alarm.absence = trackAbsence(alarm.absence, ringing && state === 'away' && !alarm.obs.bedMaybeTaken && alarm.darkSince === null, now);
  const elapsed = now - alarm.stageAt;
  if (alarm.stage === 'ring' && alarm.obs?.up) {
    // A page opened again keeps when they first stood.
    alarm.upAt ??= new Date().toISOString();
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
    enter(standLine(alarm) && !alarm.thoughtUsed ? 'thought' : 'routine', now);
    if (alarm.stage === 'thought' && alarm.plan) log.info('plan shown');
  } else if (alarm.stage === 'thought' && elapsed >= THOUGHT_MS) {
    enter('routine', now);
  } else if (alarm.stage === 'quick' && !alarm.escalating) {
    lookQuickly(now);
  } else if (alarm.stage === 'escalated') {
    lookEscalated(now);
  }
  // Typing that stood in for the camera left no quiet, so the next stand in the routine earns it back.
  if (!alarm.quiet && alarm.obs?.up && ['up', 'routine'].includes(alarm.stage)) setQuiet(startQuiet(now));
  if (alarm.quiet) alarm.level = upVolume(alarm.level, alarm.quiet.on, dt);
  else if (ringing) alarm.level = nextVolume(alarm.level, state === 'standing' || squatting(alarm.rs, state), dt, alarm.riseMs);
}

// The guide hears what changed since the frame before. The log names each line by its id alone.
function guide(cue, now) {
  const asking = alarm.stage === 'escalated' && upButton(alarm);
  const seen = { stage: alarm.stage, asking, rs: alarm.rs, cue, quiet: alarm.quiet, selfie: alarm.selfie?.result === null ? alarm.selfie : null, passed: alarm.stage === 'done' && alarm.session.phase === 'passed' };
  const { lines, repeatAt } = voiceStep(alarm.said.repeatAt, alarm.said.seen, seen, now);
  alarm.said = { seen, repeatAt };
  for (const line of lines) log.info('voice', { line });
  alarm.voice.say(lines);
}

// A voice line never plays over the song: the song fades out before it and back in after it, and so a song that comes
// back with a line comes back after it.
function playLevel(now, dt) {
  if (!alarm.sound) return;
  const level = roomQuiet(alarm.absence, now) ? Math.min(QUIET_VOLUME, alarm.level) : alarm.level;
  alarm.heard = alarm.voice?.speaking ? Math.max(0, alarm.heard - dt / FADE_MS) : Math.min(level, alarm.heard + dt / FADE_MS);
  alarm.sound.set(alarm.heard);
  logVolume(level, now);
}

// Same rule as a camera that stops: what a hidden page saw last must not keep the song quiet. Back in front, the camera
// gets a fresh chance to send before it counts as stalled.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) alarm.obs = null;
  else if (alarm.lastFrameAt !== null) {
    alarm.lastFrameAt = performance.now();
    lag.sinceFrame = 0;
  }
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
  // A hidden page neither judges the camera nor opens it: the camera only ever runs in a window in front.
  if (!document.hidden) watchCamera(now);
  if (alarm.camera === 'on' && alarm.frameFresh && !document.hidden) {
    alarm.frameFresh = false;
    try {
      observe(now);
    } catch (error) {
      fallback('model', { error: error.message });
    }
  }
  advance(now, dt);
  if (alarm.selfie?.result === null) stepSelfie(now);
  const model = screenModel(alarm, now, Date.now());
  view.render(model);
  // While typing stands in for the camera the screen asks for the phrase, not the step, so the guide waits.
  if (alarm.voice && !alarm.fallback) guide(model.cue, now);
  playLevel(now, dt);
}

// A page opened again while the alarm rings carries on from the step the last one reached: the steps as they were built,
// when they first stood, the tasks done and whether the thought was shown. Progress it cannot use, a routine already over
// or any fault in reading it leaves the fresh start.
function resumeFrom(progress) {
  try {
    const rs = resumeRoutine(progress, 0, Date.now(), null);
    if (!rs || rs.done) return;
    Object.assign(alarm, { resume: progress, steps: progress.steps, upAt: progress.upAt, tasks: progress.tasks, thoughtUsed: progress.thoughtUsed });
    log.info('resume', { index: progress.index, steps: progress.steps.length });
  } catch {}
}

const session = await quietly(call('GET', '/api/alarm'));
alarm.session = session;
log.info('open', { kind: session?.kind ?? null, phase: session?.phase ?? null, escalated: Boolean(session?.escalatedAt) });
// Only a ringing page beats; one that has ended closes by itself.
setInterval(() => {
  if (!ENDED.includes(alarm.stage)) heartbeat();
}, HEARTBEAT_MS);
if (session?.phase === 'ringing') {
  // A re-check has no routine, so it neither builds one nor carries one on.
  const morning = session.kind !== 'recheck';
  if (morning) {
    alarm.steps = buildRoutine(Math.random);
    resumeFrom(session.progress);
  }
  alarm.level = ringingVolume(Date.now() - ringTime(session), alarm.riseMs);
  // A re-check first looks, with the song off; one the server took full screen rings at once.
  if (!morning && !session.escalatedAt) enter('quick', performance.now());
  else ring();
  heartbeat();
  if (morning) quietly(call('GET', '/api/plan')).then((answer) => (alarm.plan = answer?.plan ?? null));
  const [settings, room] = await Promise.all([quietly(call('GET', '/api/settings')), quietly(call('GET', '/api/room'))]);
  alarm.lamp = Boolean(settings?.lampPort);
  // The song starts before the settings arrive, so a different climb time only ever lifts the level to where it would be by now.
  alarm.riseMs = settings ? settings.riseSeconds * 1000 : DEFAULT_RISE_MS;
  alarm.level = Math.max(alarm.level, ringingVolume(Date.now() - ringTime(session), alarm.riseMs));
  alarm.washroomMs = settings ? settings.washroomMinutes * 60_000 : DEFAULT_WASHROOM_MS;
  alarm.name = settings?.name ?? '';
  // The morning routine waits for the camera, started below, so squats can still join it. A page carrying on keeps the
  // steps it was given.
  if (morning && settings?.extras.squats && !alarm.resume) alarm.steps = buildRoutine(Math.random, { squats: true });
  alarm.stepsSettled = morning;
  alarm.selfieOn = Boolean(settings?.extras.selfie);
  if (settings?.extras.voice) alarm.voice = createVoice({ alarmVolume: settings.alarmVolume });
  alarm.room = room;
  alarm.cameraMatch = settings?.cameraMatch ?? '';
  alarm.recordOn = settings?.recordCamera === true;
  startCamera();
} else {
  alarm.camera = 'off';
  await settle(session);
}
requestAnimationFrame(frame);
