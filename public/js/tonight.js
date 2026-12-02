import { api, icon } from './app-window.js';
import { findCamera, loadPerception, openCamera, stopStream } from './camera-access.js';
import { EMPTY_CHECKLIST, updateChecklist } from './camera-readings.js';
import { hhmm, sleepVerdict } from './clock.js';
import { classifyPose } from './logic/pose.js';
import { CHECKS, summarize } from './check-rows.js';

const SOUND_MS = 3000;
const LAMP_OFF_MS = 2000;
const MODEL_TIMEOUT_MS = 60_000;
const SEE_TIMEOUT_MS = 20_000;
const SERVER_IDS = CHECKS.filter((c) => c.server).map((c) => c.id);
const POSE_WORDS = { standing: 'standing', sitting: 'sitting', lying: 'lying down' };
const CAMERA_ERRORS = { NotReadableError: 'Busy in another app', NotAllowedError: 'Blocked for this window', NotFoundError: 'No camera found' };
const NO_CAMERA_FIX = 'Plug a camera in, then retest.';
const HIDDEN = 'Stopped while the window was hidden';
// The checks only they can judge: what each Yes and No means.
const ANSWERS = { sound: ['Heard at alarm volume', 'Not heard'], lamp: ['Came back on by itself', 'Stayed off'] };

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const rows = new Map(CHECKS.map((check) => [check.id, { ...check, state: 'todo', detail: check.idle, fixLine: null }]));
const running = new Set();
let settings = { cameraMatch: '', lampPort: null };
let cameraCheck = null;
let savePending = false;

function button(label, onClick, { primary = false, iconName } = {}) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = primary ? 'btn sm' : 'btn ghost sm';
  el.innerHTML = iconName ? icon(iconName) : '';
  el.append(label);
  el.addEventListener('click', onClick);
  return el;
}

const groupOf = (row) => (row.server ? 'server' : row.id.startsWith('camera') ? 'camera' : row.id);

function actions(row) {
  if (row.state === 'fail') return [button('Retest', () => run(groupOf(row)), { iconName: 'retry' })];
  if (row.state === 'todo' && row.action) return [button(row.action, () => run(groupOf(row)))];
  if (row.state !== 'ask') return [];
  if (row.id === 'sleep') return [button('Sleep now', () => run('sleepNow'), { primary: true }), button('Cancel', () => set('sleep', 'todo', row.idle))];
  const [yes, no] = ANSWERS[row.id];
  return [button('Yes', () => set(row.id, 'pass', yes), { primary: true }), button('No', () => set(row.id, 'fail', no))];
}

function render(row) {
  row.el.className = `tl ${row.state}`;
  const detail = row.el.querySelector('.dt');
  detail.textContent = sentence(row.detail);
  detail.title = detail.textContent;
  const fix = row.el.querySelector('.fix');
  fix.hidden = !row.fixLine;
  fix.lastElementChild.textContent = row.fixLine ?? '';
  row.el.querySelector('.act').replaceChildren(...actions(row));
}

function renderSummary() {
  const states = [...rows.values()].map((row) => row.state);
  const counts = summarize(states);
  for (const [key, word] of [['pass', 'pass'], ['fail', 'to fix'], ['run', 'checking'], ['todo', 'to run']]) {
    $(`c-${key}`).textContent = `${counts[key]} ${word}`;
    $(`c-${key}`).hidden = counts[key] === 0;
  }
  [...$('strip').children].forEach((cell, i) => (cell.className = { ask: 'run', todo: '' }[states[i]] ?? states[i]));
  $('run-all').disabled = running.size > 0;
}

// Settings opens in another Chrome profile, so it learns the last run from the server.
// Results settled in the same tick (all server rows at once) go out as one save.
function saveSoon() {
  if (savePending) return;
  savePending = true;
  queueMicrotask(() => {
    savePending = false;
    const results = [...rows.values()].map(({ id, state }) => ({ id, state: state === 'pass' || state === 'fail' ? state : 'todo' }));
    api('PUT', '/api/checks/last', { results }).catch(() => {});
  });
}

function show(id, state, detail, fixLine = rows.get(id).fix) {
  const row = rows.get(id);
  Object.assign(row, { state, detail, fixLine: state === 'fail' ? fixLine : null });
  render(row);
  renderSummary();
}

function set(id, state, detail, fixLine) {
  show(id, state, detail, fixLine);
  if (state === 'pass' || state === 'fail') saveSoon();
}

async function call(path, body) {
  const { ok, data } = await api('POST', path, body);
  if (!ok) throw new Error(data.error);
}

async function runServer() {
  for (const id of SERVER_IDS) set(id, 'run', 'Checking…');
  try {
    const { ok, data } = await api('GET', '/api/checks');
    if (!ok) throw new Error(data.error);
    for (const result of data) if (SERVER_IDS.includes(result.id)) set(result.id, result.ok ? 'pass' : 'fail', result.detail);
  } catch {
    for (const id of SERVER_IDS) set(id, 'fail', 'App closed', 'Start NoSnooze again, then retest.');
  }
}

const cameraPermission = async () => (await navigator.permissions.query({ name: 'camera' })).state;

// Test tonight opens in the alarm's own Chrome profile (from the tray or Settings), so the grant stored here is the one the morning uses.
async function runCamera() {
  set('cameraSees', 'todo', rows.get('cameraSees').idle);
  set('cameraPermission', 'run', 'Asking…');
  let permission = await cameraPermission();
  if (permission === 'prompt') {
    // "Allow this time" would be gone by the morning.
    set('cameraPermission', 'run', 'Choose “Allow while visiting the site”');
    try {
      stopStream(await navigator.mediaDevices.getUserMedia({ video: true }));
    } catch (error) {
      if (error.name === 'NotFoundError') return set('cameraPermission', 'fail', 'No camera to ask with', NO_CAMERA_FIX);
    }
    permission = await cameraPermission();
  }
  if (permission !== 'granted') return set('cameraPermission', 'fail', permission === 'denied' ? 'Blocked for this window' : 'Not allowed yet');
  set('cameraPermission', 'pass', 'Allowed');

  set('cameraSees', 'run', 'Looking for a camera…');
  const device = await findCamera(settings.cameraMatch).catch(() => null);
  if (!device) return set('cameraSees', 'fail', 'No camera found', NO_CAMERA_FIX);
  const match = settings.cameraMatch.trim();
  const named = !match || device.label.toLowerCase().includes(match.toLowerCase());
  await lookForPerson(device, named ? device.label : `${device.label} (no ${match})`);
}

// The time limit runs on the wall clock: animation frames stop in a hidden window.
function watchForPerson(video, check) {
  return new Promise((resolve) => {
    let list = EMPTY_CHECKLIST;
    let frame;
    let timer;
    const finish = (state) => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      resolve(state);
    };
    const step = (now) => {
      list = updateChecklist(list, classifyPose(check.perception.detect(now).poses, video.videoWidth / video.videoHeight).state, true, now);
      if (list.person) return finish(list.state);
      frame = requestAnimationFrame(step);
    };
    timer = setTimeout(() => finish(null), SEE_TIMEOUT_MS);
    check.stop = () => finish(null);
    frame = requestAnimationFrame(step);
  });
}

// The camera is on only for this check and only while the window is in front; it and the models are released as soon as either ends.
async function lookForPerson(device, cameraName) {
  set('cameraSees', 'run', 'Camera on · nothing saved · loading the pose model');
  const check = { stream: null, perception: null, hidden: document.hidden, stop: () => {} };
  const stillShown = () => {
    if (check.hidden) throw new Error(HIDDEN);
  };
  cameraCheck = check;
  try {
    stillShown();
    check.stream = await openCamera(device);
    stillShown();
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = check.stream;
    await video.play();
    check.perception = await loadPerception(video, MODEL_TIMEOUT_MS);
    stillShown();
    set('cameraSees', 'run', 'Camera on · nothing saved · stand in view');
    const state = await watchForPerson(video, check);
    stillShown();
    if (state) set('cameraSees', 'pass', `Saw you ${POSE_WORDS[state]} · ${cameraName}`);
    else set('cameraSees', 'fail', `Nobody seen in ${SEE_TIMEOUT_MS / 1000} s · ${cameraName}`);
  } catch (error) {
    set('cameraSees', 'fail', CAMERA_ERRORS[error.name] ?? error.message, error.message === HIDDEN ? 'Keep this window in front during the check, then retest.' : undefined);
  } finally {
    stopStream(check.stream);
    check.perception?.close();
    cameraCheck = null;
  }
}

function stopCameraCheck() {
  if (!cameraCheck) return;
  cameraCheck.hidden = true;
  stopStream(cameraCheck.stream);
  cameraCheck.stop();
}

async function runSound() {
  set('sound', 'run', 'Playing…');
  try {
    await call('/api/checks/sound', {});
    const res = await fetch('/api/song');
    if (!res.ok) return set('sound', 'fail', 'No song to play', rows.get('songs').fix);
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    try {
      await audio.play();
      await wait(SOUND_MS);
    } finally {
      audio.pause();
      URL.revokeObjectURL(url);
    }
    // Playing proves only that the page made sound; only they know it reached the speakers.
    set('sound', 'ask', 'Did you hear it?');
  } catch (error) {
    set('sound', 'fail', error.message);
  }
}

// The lamp has to light by itself when power returns, which is all the relay can do at ring time.
async function runLamp() {
  try {
    set('lamp', 'run', 'Switching off…');
    await call('/api/checks/lamp', { on: false });
    await wait(LAMP_OFF_MS);
    set('lamp', 'run', 'Switching on…');
    await call('/api/checks/lamp', { on: true });
    set('lamp', 'ask', 'Did the lamp come back on?');
  } catch (error) {
    set('lamp', 'fail', error.message, 'Check the relay and its port in Settings, then retest.');
  }
}

// The server answers only after its early-failure window, which on a real sleep ends after the wake, so the clock is first read
// before asking. A connection broken by the sleep is no failure if the clock shows the laptop slept.
async function sleepNow() {
  set('sleep', 'run', 'Going to sleep…');
  const startedAt = Date.now();
  let failure = null;
  try {
    await call('/api/checks/sleep-test', {});
  } catch (error) {
    failure = error;
  }
  let lastLookAt = startedAt;
  const look = () => {
    const now = Date.now();
    const verdict = sleepVerdict(startedAt, lastLookAt, now);
    lastLookAt = now;
    if (verdict === 'slept') set('sleep', 'pass', `Slept and woke at ${hhmm(new Date(now))}`);
    if (verdict === 'awake') set('sleep', 'fail', 'The laptop stayed awake');
    return verdict !== 'waiting';
  };
  if (look()) return;
  if (failure) return set('sleep', 'fail', failure.message);
  set('sleep', 'run', 'Asleep soon, wakes about 2 min later');
  const timer = setInterval(() => look() && clearInterval(timer), 1000);
}

const RUNNERS = {
  server: runServer,
  camera: runCamera,
  sound: runSound,
  lamp: runLamp,
  sleep: async () => set('sleep', 'ask', 'Sleeps about 2 min, then wakes. Save your work first.'),
  sleepNow,
};

async function run(group) {
  if (running.has(group)) return;
  running.add(group);
  renderSummary();
  try {
    await RUNNERS[group]();
  } finally {
    running.delete(group);
    renderSummary();
  }
}

// Lamp and sleep wait for them: one needs their eyes, the other puts the laptop to sleep.
async function runAll() {
  $('run-all').disabled = true;
  await Promise.all([run('server'), run('camera')]);
  await run('sound');
}

for (const row of rows.values()) {
  row.el = document.createElement('div');
  row.el.innerHTML = `<span class="mk"><svg class="i ck"><use href="#i-check"/></svg><svg class="i xx"><use href="#i-x"/></svg></span>${icon(row.icon)}<span class="said" aria-live="polite" aria-atomic="true"><span class="nm">${row.name}</span><span class="dt"></span></span><span class="act"></span><span class="fix" hidden>${icon('arrow')}<span></span></span>`;
  $('rows').append(row.el);
  render(row);
}
$('strip').innerHTML = CHECKS.map(() => '<i></i>').join('');
$('run-all').addEventListener('click', runAll);
addEventListener('pagehide', stopCameraCheck);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCameraCheck();
});
renderSummary();

try {
  settings = (await api('GET', '/api/settings')).data;
} catch {
  // Each check then reports the closed app itself.
}
// Only shown, not saved: opening the page must not replace the last run.
if (!settings.lampPort) show('lamp', 'pass', 'Skipped, no lamp port set');
