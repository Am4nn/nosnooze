import { api } from './app-window.js';
import { findCamera, frameLight, loadPerception, openCamera, stopStream } from './camera-access.js';
import { EMPTY_CHECKLIST, MIN_LIGHT, updateChecklist } from './camera-readings.js';
import { createRoomZones } from './camera-room.js';
import { classifyPose } from './logic/pose.js';

const MODEL_TIMEOUT_MS = 60_000;
const LIGHT_EVERY_MS = 500;
const FPS_WINDOW_MS = 1000;
const MIN_VISIBILITY = 0.5;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const POSE_NOTES = { standing: 'Counts for the routine', sitting: "Doesn't count, stand up straight", lying: 'Seen lying down', away: 'Nobody in view' };
const PROBLEMS = {
  NotAllowedError: ['Camera blocked', "Allow the camera in Chrome's site settings, then try again."],
  NotFoundError: ['No camera found', 'Plug a camera in, then try again.'],
  NotReadableError: ['Camera busy', 'Close the app that is using it, then try again.'],
  ended: ['Camera disconnected', 'Plug it back in, then try again.'],
  hidden: ['Camera paused', 'It stays off while this window is hidden.'],
};

const $ = (id) => document.getElementById(id);
const video = $('video');
const zones = createRoomZones(video);
let cameraMatch = '';
let stream = null;
let stoppedBy = null;
let perception = null;
let modelLoad = null;
let list = EMPTY_CHECKLIST;
let light = 0;
let lastLightAt = -Infinity;
let frames = 0;
let framesSince = 0;

function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function setNote(id, text, kind = '') {
  setText(id, text);
  $(id).className = `note ${kind}`;
}

function setCameraOn(on) {
  $('cam-state').classList.toggle('on', on);
  $('cam-state').querySelector('use').setAttribute('href', on ? '#i-cam' : '#i-camoff');
  $('cam-state').lastElementChild.textContent = on ? 'Camera on · nothing saved' : 'Camera off · nothing was saved';
  document.querySelector('.view').classList.toggle('live', on);
  $('live-plate').hidden = !on;
}

function showMessage(iconName, title, text = '', canRetry = false) {
  $('msg-icon').querySelector('use').setAttribute('href', `#i-${iconName}`);
  $('msg-title').textContent = title;
  $('msg-text').textContent = text;
  $('retry').hidden = !canRetry;
  $('view-msg').hidden = false;
}

function drawSkeleton(pose) {
  const points = pose?.map((p) => ({ x: (1 - p.x) * video.videoWidth, y: p.y * video.videoHeight, seen: p.visibility > MIN_VISIBILITY }));
  const at = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  const bones = points ? BONES.filter(([a, b]) => points[a].seen && points[b].seen).map(([a, b]) => `M${at(points[a])}L${at(points[b])}`) : [];
  const joints = points ? JOINTS.filter((i) => points[i].seen).map((i) => `M${at(points[i])}h0`) : [];
  $('bones').setAttribute('d', bones.join(''));
  $('joints').setAttribute('d', joints.join(''));
}

function measureLight() {
  light = frameLight(video);
  zones.setLight(light);
  const ok = light >= MIN_LIGHT;
  $('light-fill').style.transform = `scaleX(${light})`;
  $('light-fill').classList.toggle('low', !ok);
  setText('light-value', `${Math.round(light * 100)}%`);
  setNote('light-note', ok ? 'Enough to see you' : 'Too dark, turn a light on', ok ? '' : 'warn');
}

function showPose(state) {
  setText('pose', state);
  $('pose').classList.toggle('away', state === 'away');
  setNote('pose-note', POSE_NOTES[state]);
}

function onFrame(now) {
  if (!stream) return;
  frames += 1;
  if (now - framesSince >= FPS_WINDOW_MS) {
    setText('cam-mode', `${video.videoWidth}×${video.videoHeight} · ${Math.round((frames * 1000) / (now - framesSince))} fps`);
    frames = 0;
    framesSince = now;
  }
  if (now - lastLightAt >= LIGHT_EVERY_MS) {
    lastLightAt = now;
    measureLight();
  }
  let state = 'away';
  if (perception) {
    const { poses, objects } = perception.detect(now);
    const seen = classifyPose(poses, video.videoWidth / video.videoHeight);
    state = seen.state;
    drawSkeleton(seen.person ?? poses[0]);
    showPose(state);
    zones.see(objects, poses);
  }
  list = updateChecklist(list, state, light >= MIN_LIGHT, now);
  for (const item of document.querySelectorAll('[data-check]')) item.classList.toggle('pass', list[item.dataset.check]);
  video.requestVideoFrameCallback(onFrame);
}

function stopCamera(reason) {
  stopStream(stream);
  stream = null;
  stoppedBy = reason;
  drawSkeleton(null);
  setCameraOn(false);
  zones.setLive(false);
  const [title, text] = PROBLEMS[reason] ?? ['Camera stopped', 'Try again.'];
  showMessage('camoff', title, text, true);
}

// The models are tied to this page's one video element, so a restarted camera reuses them, and only one load runs at a time.
async function loadModel() {
  setText('pose', '--');
  setNote('pose-note', 'Loading the pose model…');
  try {
    perception = await loadPerception(video, MODEL_TIMEOUT_MS);
  } catch (error) {
    modelLoad = null;
    setNote('pose-note', error.message, 'err');
  }
}

async function start() {
  stoppedBy = null;
  showMessage('cam', 'Starting camera');
  try {
    const device = await findCamera(cameraMatch);
    if (!device) return stopCamera('NotFoundError');
    stream = await openCamera(device);
    stream.getVideoTracks()[0].addEventListener('ended', () => stopCamera('ended'));
    video.srcObject = stream;
    await video.play();
    $('skeleton').setAttribute('viewBox', `0 0 ${video.videoWidth} ${video.videoHeight}`);
    setText('cam-name', device.label || 'Camera');
  } catch (error) {
    return stopCamera(error.name);
  }
  if (document.hidden) return stopCamera('hidden');
  $('view-msg').hidden = true;
  setCameraOn(true);
  zones.setLive(true);
  framesSince = performance.now();
  video.requestVideoFrameCallback(onFrame);
  modelLoad ??= loadModel();
}

$('light-floor').style.left = `${MIN_LIGHT * 100}%`;
$('retry').addEventListener('click', start);
// The camera is on only while this window is open and in front.
addEventListener('pagehide', () => stopStream(stream));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream) stopCamera('hidden');
  else if (!document.hidden && stoppedBy === 'hidden') start();
});
try {
  cameraMatch = (await api('GET', '/api/settings')).data.cameraMatch;
} catch {
  // Without settings the first camera is used, as the alarm would.
}
await zones.load();
start();
