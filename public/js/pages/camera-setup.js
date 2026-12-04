// Camera setup, the #/camera page: five steps that map the room the alarm watches. The camera is on for the whole
// wizard, and only the outlines are kept, never a picture.
import { loadStyles } from '../app-window.js';
import { findCamera, frameLight, grabFrame, loadPerception, openCamera, stopStream } from '../camera-access.js';
import { MIN_LIGHT } from '../camera-readings.js';
import { hipCentre } from '../logic/pose.js';
import { seePeople, startPresence } from '../logic/presence.js';
import { BED_SAMPLES, bedZone, bedZoneOrSeen, confirmOutlines, DEFAULT_DOOR_NAME, emptyRoom, MAX_DOOR_NAME, MAX_DOORS, MAX_POINTS, MIN_POINTS, outlineProblem, roomComplete, smoothBed, washroomDoor, withDetectedBed, withDoors } from '../logic/room.js';
import { addBed, addDoor, areaPoints, areasOf, deleteArea, hitTest, insertPoint, movePoint, removePoint, splitEdge } from '../logic/room-edit.js';
import { answerRoomCheck, EMPTY_MS, holdFor, lieVerdict, standVerdict, startRoomCheck, startWalk, stepRoomCheck, stepWalk } from '../logic/setup.js';
import { pageLog } from '../log.js';

const STEPS = ['Check', 'Step out', 'Fix shapes', 'Name doors', 'You in the room'];
const SUMMARY = STEPS.length + 1;
const TASKS = ['lie', 'stand', 'walk'];
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const MODEL_TIMEOUT_MS = 60_000;
const LIGHT_EVERY_MS = 500;
const FPS_WINDOW_MS = 1000;
const TICK_MS = 250;
const COUNTDOWN_S = 10;
// With the room empty and lit this long and still no bed, the detector does not see one.
const BED_WAIT_MS = 8000;
// The local AI usually answers in about these times; its bars are drawn against them and never quite fill before the answer.
const DOORS_USUAL_MS = 30_000;
const EMPTY_CHECK_USUAL_MS = 20_000;
const AI_BAR_MAX = 0.94;
// The server gives a cold model eight minutes; the page waits a little longer so it hears the server's answer.
const LOCAL_AI_WAIT_MS = 9 * 60_000;
// The model enlarges any picture under about this many pixels before it looks, and its boxes would then be in the
// enlarged picture's pixels, so a smaller frame is enlarged here instead.
const MODEL_MIN_PIXELS = 1036 * 784;
const TASK_HOLD_MS = 5000;
const TOAST_MS = 4000;
const NUDGE_PX = 1;
const NUDGE_FAR_PX = 10;
// A tag sits on top of its outline, so near the picture's top edge it is held down by its own height; in the top-left
// corner, which the Live plate holds, it is held below the plate.
const TAG_TOP_REM = 1.625;
const TAG_UNDER_PLATE_REM = 4.25;
const PLATE_SHARE = 0.2;
const MIN_VISIBILITY = 0.5;
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const NAMES = ['Balcony', 'Other'];
const ICONS = {
  cam: '<path d="M3 8h3.2l1.8-2.5h8L17.8 8H21v11H3z"/><circle cx="12" cy="13.3" r="3.4"/>',
  camoff: '<path d="M9 5.5h7L17.8 8H21v10M18 19H3V8h3"/><path d="M10 11a3.4 3.4 0 0 0 4.6 4.8"/><path d="M3 3l18 18"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  retry: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5"/>',
  undo: '<path d="M4 9h11a5 5 0 0 1 0 10h-4"/><path d="M8 5L4 9l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  person: '<circle cx="12" cy="4.5" r="2"/><path d="M12 8v7M12 15l-3 6M12 15l3 6M8 10.5l4-2 4 2"/>',
  bed: '<path d="M3 19V6M3 15h18v4M21 15v-2.5A2.5 2.5 0 0 0 18.5 10H11v5"/><circle cx="7" cy="11.5" r="2"/>',
  door: '<path d="M6 21V3h12v18M3 21h18"/><path d="M14.5 12h.01"/>',
  drop: '<path d="M12 3.5c3.2 4.2 5.5 7.3 5.5 10.3a5.5 5.5 0 0 1-11 0c0-3 2.3-6.1 5.5-10.3z"/>',
  down: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
};
const icon = (name) => `<svg class="i" aria-hidden="true"><use href="#cs-${name}"/></svg>`;
const SPRITE = `<svg class="sprite" aria-hidden="true"><defs>${Object.entries(ICONS).map(([id, d]) => `<symbol id="cs-${id}" viewBox="0 0 24 24">${d}</symbol>`).join('')}</defs></svg>`;
const LAYOUT = `${SPRITE}
<nav class="cs-steps" aria-label="Setup steps">
  <button type="button" class="cs-back" data-act="back">${icon('back')}<span></span></button>
  <ol>${STEPS.map((name, i) => `<li class="cs-step"><span class="cs-n"><b>${i + 1}</b>${icon('check')}</span><span class="cs-sn">${name}</span><i class="cs-sbar"><i></i></i></li>`).join('')}</ol>
</nav>
<div class="cs-body">
  <section class="cs-left">
    <h2 class="lg cs-inst" tabindex="-1"></h2>
    <p class="cs-sub"></p>
    <div class="cs-rows"></div>
    <div class="cs-acts"></div>
  </section>
  <section class="cs-right">
    <div class="cs-pic">
      <div class="cs-frame">
        <div class="cs-mirror">
          <video muted playsinline></video>
          <svg class="cs-ov" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><g class="cs-shapes"></g><path class="cs-bones"/><path class="cs-joints"/></svg>
        </div>
        <div class="cs-marks"></div>
      </div>
      <p class="cs-plate"><span></span></p>
      <div class="cs-count"><span>Starting in</span><b class="lg"></b></div>
      <p class="cs-banner">${icon('person')}<span>Still see you · step out</span></p>
      <div class="cs-msg"><svg class="i" aria-hidden="true"><use href="#cs-cam"/></svg><p></p><p></p></div>
      <p class="cs-toast">${icon('x')}<span>Point removed ·</span><button type="button" data-act="undo">Undo</button></p>
    </div>
    <div class="cs-why">
      <p class="cs-text"></p>
      <div class="cs-foot">
        <p class="cs-status" role="status"></p>
        <div class="cs-bar"><span></span><span class="cs-track"><i></i></span><b></b></div>
        <p class="cs-hints"><span>${icon('arrow')}Drag a point</span><span>${icon('plus')}Click an edge to add a point</span><span><kbd>Del</kbd> or right-click removes a point</span></p>
      </div>
    </div>
  </section>
</div>`;

// Each camera problem as the instruction, the row's line and the sentence under the picture.
const PROBLEMS = {
  NotAllowedError: ['Allow the camera', "Camera blocked · allow it in Chrome's site settings", 'Chrome is keeping the camera from this app. Allow it in the site settings, then try again.'],
  NotFoundError: ['Plug in the camera', 'No camera found · plug one in, then try again', 'No camera answered. Plug it in, then try again.'],
  NotReadableError: ['Free the camera', 'Camera busy · close the app using it', 'Another app is using the camera. Close it, then try again.'],
  ended: ['Plug the camera back in', 'Camera disconnected · plug it back in', 'The camera went away. Plug it back in, then try again.'],
};
const STOPPED = ['Try the camera again', 'Camera stopped · try again', 'The camera stopped. Try again.'];
// Why the doors were not found, as the row's line and the sentence under the picture.
const DOOR_PROBLEMS = {
  missing: ["The local AI isn't set up · add the doors by hand", "The local AI on this laptop isn't set up, so the doors can't be found for you. Add them by hand in step 3; it takes a minute."],
  silent: ["The local AI didn't answer · try again", 'The local AI took too long, which can happen while it starts the first time. Try again, or add the doors yourself in step 3.'],
  none: ['None found · add them by hand in step 3', 'The local AI found no doors in the picture. Try again with the doors in view, or add them by hand in step 3.'],
  closed: ['The app stopped · open it again', 'NoSnooze stopped while looking. Open it again, then try again.'],
};

// What is wrong with an outline being edited, and how to fix it.
const OUTLINE_PROBLEMS = {
  cross: ['Edges cross', 'move a point back, or Undo'],
  thin: ['Too thin', 'drag a point out, or Undo'],
};

const log = pageLog('camera');
const stepLabel = (step) => STEPS[step - 1] ?? 'Summary';
const freshEdit = () => ({ area: null, point: null, history: [], fresh: null });
const freshMap = () => ({ phase: 'count', countFrom: Date.now(), seen: false, check: startRoomCheck(), emptySince: null, lastMs: null, bed: null, bedMs: 0, bedResult: null, doorsFrom: null, doorsMs: null, found: 0, problem: null });

// Kept while the page is away, so leaving by a tab and coming back resumes where it was.
const wizard = { step: 1, done: new Set(), room: null, edited: false, saveError: null, cameraName: '', lightPct: null, map: null, edit: freshEdit(), tasks: { lie: 'todo', stand: 'todo', walk: 'todo' } };
let api = null;
let page = null;

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mirrored = (p) => ({ x: 1 - p.x, y: p.y });
const doorOrder = (room) => (room.doors ?? []).map((d, i) => [d.points.reduce((sum, p) => sum + 1 - p.x, 0) / d.points.length, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
const doorNumber = (room, i) => doorOrder(room).indexOf(i) + 1;
const doorName = (room, i) => (i === room.washroom ? 'Washroom' : room.doors[i].name);
// Until a door has a name of its own it goes by its number, as in the list of doors to name.
const named = (room, i) => i === room.washroom || room.doors[i].name !== DEFAULT_DOOR_NAME;
const areaName = (room, area) => (area === 'bed' ? 'Bed' : named(room, area) ? `${doorName(room, area)} door` : `Door ${doorNumber(room, area)}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const seconds = (ms) => (Math.min(ms, TASK_HOLD_MS) / 1000).toFixed(1);
const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const activeTask = () => TASKS.find((k) => wizard.tasks[k] === 'todo') ?? null;
const nextStep = () => [1, 2, 3, 4, 5].find((s) => !wizard.done.has(s)) ?? SUMMARY;
const badAreas = () => areasOf(wizard.room).filter((area) => outlineProblem(areaPoints(wizard.room, area)));

async function getJson(path) {
  try {
    const response = await api(path);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// The server's copy carries the time stamp; a newer local change is never overwritten by an older answer.
async function saveRoom() {
  const room = wizard.room;
  try {
    const response = await api('/api/room', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(room) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (wizard.room === room) {
      wizard.room = data;
      wizard.edited = false;
    }
    wizard.saveError = null;
    return true;
  } catch (error) {
    wizard.saveError = /rehearsal/i.test(error.message) ? 'A rehearsal is running · save after it ends' : "Couldn't save the map · try again";
    return false;
  } finally {
    render();
  }
}

function change(room) {
  wizard.room = room;
  wizard.edited = true;
}

function enterStep(step, resuming = false) {
  wizard.step = step;
  log.info('step start', { step: stepLabel(step) });
  if (step === 2 && (!wizard.map || ['count', 'empty', 'bed'].includes(wizard.map.phase))) wizard.map = freshMap();
  // Undo reaches back across steps; only the selection starts afresh.
  if (step === 3 && !resuming) Object.assign(wizard.edit, { area: areasOf(wizard.room).includes(wizard.edit.area) ? wizard.edit.area : (areasOf(wizard.room).at(-1) ?? null), point: null });
  if (step === 5) resetTask();
  if (!page) return;
  if (step === SUMMARY) stopCamera('off');
  else if (!page.stream && page.cam !== 'starting') startCamera();
  render();
  if (!resuming) page.el.inst.focus({ preventScroll: true });
}

async function finishStep() {
  const step = wizard.step;
  if (step === 3 && wizard.room.moved) change(confirmOutlines(wizard.room));
  if ((step === 3 || step === 4) && wizard.edited && !(await saveRoom())) return;
  wizard.done.add(step);
  log.info('step done', { step: stepLabel(step) });
  if (step === 1) wizard.lightPct = Math.round(page.light * 100);
  // A washroom door deleted while fixing the shapes has to be picked again, and a map still flagged as moved (no bed seen
  // this run) has to be confirmed by hand in step 3 before the alarm trusts it.
  if (wizard.room.washroom === null) wizard.done.delete(4);
  if (wizard.room.moved) wizard.done.delete(3);
  enterStep(nextStep());
}

function startOver() {
  wizard.map?.abort?.abort();
  Object.assign(wizard, { done: new Set(), saveError: null, lightPct: null, map: null, edit: freshEdit(), tasks: { lie: 'todo', stand: 'todo', walk: 'todo' } });
  enterStep(1);
}

function rerun(step) {
  wizard.done.delete(step);
  if (step === 2) wizard.map = null;
  if (step === 5) wizard.tasks = { lie: 'todo', stand: 'todo', walk: 'todo' };
  enterStep(step);
}

function goBack() {
  if (wizard.step === 1) return page.ctx.navigate('#/settings');
  if (wizard.step === 3 && badAreas().length) {
    page.blocked = true;
    return render();
  }
  enterStep(wizard.step === SUMMARY ? 5 : wizard.step - 1);
}

async function startCamera() {
  const p = page;
  Object.assign(p, { cam: 'starting', problem: null, fps: 0, lightAt: -Infinity });
  render();
  try {
    const device = await findCamera(p.cameraMatch);
    if (page !== p) return;
    if (!device) throw Object.assign(new Error('no camera'), { name: 'NotFoundError' });
    const stream = await openCamera(device);
    if (page !== p || wizard.step === SUMMARY) return stopStream(stream);
    p.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => page === p && stopCamera('ended'));
    p.video.srcObject = stream;
    await p.video.play();
    wizard.cameraName = device.label || 'Camera';
  } catch (error) {
    return page === p && stopCamera(error.name);
  }
  // Unmounting stopped the stream while it was starting; nothing here may turn the camera back on.
  if (page !== p || !p.stream) return;
  if (document.hidden) return stopCamera('hidden');
  p.cam = 'live';
  log.info('camera on');
  p.root.style.setProperty('--ar', p.video.videoWidth / p.video.videoHeight);
  p.ctx.setCameraState('on');
  p.frames = 0;
  p.framesSince = performance.now();
  p.video.requestVideoFrameCallback((now) => onFrame(p, now));
  p.modelLoad ??= loadModel(p);
  render();
}

function stopCamera(reason) {
  const p = page;
  log.info('camera off', { reason });
  stopStream(p.stream);
  p.stream = null;
  p.video.srcObject = null;
  p.pose = null;
  p.fps = 0;
  p.cam = reason === 'off' ? 'off' : reason === 'hidden' ? 'paused' : 'failed';
  p.problem = reason;
  p.ctx.setCameraState('off');
  render();
}

// The models are tied to this page's one video element, so a restarted camera reuses them.
async function loadModel(p) {
  p.model = 'loading';
  const loadingFrom = performance.now();
  try {
    const perception = await loadPerception(p.video, MODEL_TIMEOUT_MS);
    if (page !== p) return perception.close();
    p.perception = perception;
    p.model = 'ready';
    log.info('perception', { engine: perception.engine, ms: Math.round(performance.now() - loadingFrom) });
  } catch (error) {
    log.warn('perception failed', { error: error.message });
    p.model = 'failed';
    p.modelLoad = null;
  }
  render();
}

// Asked for here only, never by the alarm. Once the file is in place the models load again, so YOLO11 takes over at once.
async function downloadYolo() {
  const p = page;
  p.download = 'running';
  render();
  try {
    const response = await api('/api/models/pose/download', { method: 'POST', headers: JSON_HEADERS, body: '{}' });
    if (!response.ok) throw new Error((await response.json()).error);
    p.download = null;
    if (page !== p) return;
    p.perception?.close();
    p.perception = null;
    p.modelLoad = loadModel(p);
  } catch {
    p.download = 'failed';
  }
  render();
}

// Each step does only its own work per frame: the readings in step 1, the models in steps 2 and 5. Elsewhere the picture
// plays by itself and nothing is redrawn.
function onFrame(p, now) {
  if (page !== p || !p.stream) return;
  let changed = false;
  p.frames += 1;
  if (now - p.framesSince >= FPS_WINDOW_MS) {
    p.fps = Math.round((p.frames * 1000) / (now - p.framesSince));
    p.frames = 0;
    p.framesSince = now;
    changed = wizard.step === 1;
  }
  if (wizard.step === 1 && now - p.lightAt >= LIGHT_EVERY_MS) {
    p.lightAt = now;
    p.light = frameLight(p.video);
    changed = true;
  }
  if ((wizard.step === 2 || wizard.step === 5) && p.perception) {
    let detected;
    try {
      detected = p.perception.detect(now);
    } catch (error) {
      // Models that broke mid-run are let go, so the page offers to load them again instead of freezing on the last pose.
      log.warn('perception failed', { error: error.message });
      p.perception.close();
      p.perception = null;
      p.model = 'failed';
      p.modelLoad = null;
      render();
      return void p.video.requestVideoFrameCallback((t) => onFrame(p, t));
    }
    const { poses, objects, bedPoses } = detected;
    p.liveBed = smoothBed(p.liveBed, objects);
    // Asked to lie down, they are taken to be in bed, as at the ring: the walk there is mostly out of view, so it can't
    // be followed. A body in the bed still has to look like one.
    if (wizard.step === 5 && activeTask() === 'lie') p.presence = { ...p.presence, bedOccupied: true };
    const seen = seePeople(p.presence, poses, { aspect: p.video.videoWidth / p.video.videoHeight, bed: bedZoneOrSeen(wizard.room, p.liveBed), objects, bedPoses, nowMs: now });
    p.presence = seen.tracker;
    // Setup checks what the camera sees, so someone only taken to be in bed counts as nobody here.
    const obs = seen.unseenInBed ? { ...seen, state: 'away', person: null } : seen;
    p.pose = obs.person;
    if (wizard.step === 2) observeRoom(obs, objects, now);
    else observeTask(obs, now);
    changed = true;
  }
  if (changed) render();
  p.video.requestVideoFrameCallback((t) => onFrame(p, t));
}

// The bed is looked for only while nobody is in view, since a body on it changes its box.
function observeRoom(obs, objects, now) {
  const map = wizard.map;
  if (map.phase !== 'empty' && map.phase !== 'bed') return;
  const step = stepRoomCheck(map.check, { seen: obs.person !== null, up: obs.up }, now);
  map.check = step.check;
  if (step.ask) askRoomEmpty(map);
  map.seen = step.someone;
  if (map.seen) {
    map.emptySince = null;
    map.lastMs = null;
    return;
  }
  map.emptySince ??= now;
  if (now - map.emptySince < EMPTY_MS) return;
  map.phase = 'bed';
  map.bedMs += now - (map.lastMs ?? now);
  map.lastMs = now;
  map.bed = smoothBed(map.bed, objects);
  if (map.bed.samples >= BED_SAMPLES || map.bedMs >= BED_WAIT_MS) findDoors(map);
}

// The frame goes to the local AI once, in memory, and is never kept, as in the door search below.
async function askRoomEmpty(map) {
  const { imageBase64 } = grabFrame(page.video, page.video.videoWidth);
  const answer = await fetch('/api/room/empty', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ imageBase64 }), signal: AbortSignal.timeout(LOCAL_AI_WAIT_MS) })
    .then(async (response) => (response.status === 503 ? 'missing' : !response.ok ? 'silent' : (await response.json()).empty ? 'empty' : 'someone'))
    .catch(() => 'silent');
  log.info('room empty check', { answer });
  if (wizard.map !== map) return;
  map.check = answerRoomCheck(map.check, answer, performance.now());
  render();
}

// The frame goes to the local AI once, in memory, and is never kept. Leaving the page does not stop the search, so a
// tab visited meanwhile does not cost the answer.
async function findDoors(map) {
  if (map.bed.samples >= BED_SAMPLES) {
    const before = wizard.room;
    change(withDetectedBed(before, map.bed.box));
    // Undo must never bring back outlines from before the room was mapped again.
    wizard.edit.history = [];
    map.bedResult = before.bed && wizard.room.bed === before.bed ? 'kept' : 'found';
  } else map.bedResult = wizard.room.bed ? 'earlier' : 'none';
  map.phase = 'doors';
  map.doorsFrom = Date.now();
  const video = page.video;
  const width = Math.max(video.videoWidth, Math.ceil(Math.sqrt((MODEL_MIN_PIXELS * video.videoWidth) / video.videoHeight)));
  const frame = grabFrame(video, width);
  map.abort = new AbortController();
  // Not through api(): a request kept alive past the page is capped at 64 KB, far below one frame.
  try {
    const signal = AbortSignal.any([map.abort.signal, AbortSignal.timeout(LOCAL_AI_WAIT_MS)]);
    const response = await fetch('/api/room/doors', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(frame), signal });
    const data = await response.json();
    if (response.status === 503) map.problem = 'missing';
    else if (!response.ok) map.problem = 'silent';
    else if (!data.doors.length) map.problem = 'none';
    else if (wizard.map === map) {
      change(withDoors(wizard.room, data.doors));
      wizard.edit.history = [];
      map.found = data.doors.length;
    }
  } catch (error) {
    map.problem = error.name === 'TimeoutError' ? 'silent' : 'closed';
  }
  if (wizard.map !== map) return;
  map.doorsMs = Date.now() - map.doorsFrom;
  log.info('room mapped', { bed: map.bedResult, doors: map.found, problem: map.problem, ms: map.doorsMs });
  await saveRoom();
  map.phase = map.problem ? 'failed' : 'done';
  render();
}

function restartMap() {
  wizard.map?.abort?.abort();
  wizard.map = freshMap();
  render();
}

function resetTask() {
  if (page) page.task = { held: 0, verdict: null, walk: startWalk(), missed: false, lastMs: null, person: null };
}

function finishTask(task, result) {
  log.info('task', { task, result });
  wizard.tasks[task] = result;
  resetTask();
  if (TASKS.every((k) => wizard.tasks[k] === 'ok')) {
    change({ ...wizard.room, checkedAt: new Date().toISOString() });
    saveRoom();
  }
  render();
}

function observeTask(obs, now) {
  const t = page.task;
  const dt = t.lastMs === null ? 0 : now - t.lastMs;
  t.lastMs = now;
  const task = activeTask();
  // The same outlines a morning trusts: none while the map is flagged as moved.
  const bed = bedZone(wizard.room);
  if (task === 'lie' || task === 'stand') {
    if (task === 'lie' && !bed) return;
    t.verdict = task === 'lie' ? lieVerdict(obs, bed) : standVerdict(obs, bed);
    t.person = obs.person;
    t.held = holdFor(t.held, t.verdict, dt);
    if (t.held >= TASK_HOLD_MS) finishTask(task, 'ok');
  } else if (task === 'walk') {
    const door = washroomDoor(wizard.room);
    if (!door) return;
    t.walk = stepWalk(t.walk, obs, now, door);
    if (t.walk.through) return finishTask('walk', 'ok');
    // A walk by another door is noted and the next one is watched afresh.
    if (t.walk.through === false) Object.assign(t, { walk: startWalk(), missed: true });
  }
}

function edit(room, note = null) {
  wizard.edit.history.push(wizard.room);
  change(room);
  page.note = note;
  page.blocked = false;
}

function select(area, point = null) {
  Object.assign(wizard.edit, { area, point });
  page.note = point === null ? null : 'Point selected · drag it, or press Delete';
  render();
}

function focusHandle(area, point) {
  page.el.marks.querySelector(`.cs-handle[data-area="${area}"][data-point="${point}"]`)?.focus();
}

// From the keyboard, focus moves on to the point that took the removed one's place, so Delete can be pressed again.
function removeSelectedPoint(fromKeyboard = false) {
  const { area, point } = wizard.edit;
  if (area === null || point === null) return;
  if (areaPoints(wizard.room, area).length <= MIN_POINTS) {
    page.note = `A shape needs at least ${MIN_POINTS} points`;
    return render();
  }
  const at = areaPoints(wizard.room, area)[point];
  edit(removePoint(wizard.room, area, point));
  wizard.edit.point = fromKeyboard ? Math.min(point, areaPoints(wizard.room, area).length - 1) : null;
  page.toast = { at: Date.now(), spot: mirrored(at) };
  render();
  if (fromKeyboard) focusHandle(area, wizard.edit.point);
}

function addPointAfter(area, point) {
  if (areaPoints(wizard.room, area).length >= MAX_POINTS) {
    page.note = `${MAX_POINTS} points is the most`;
    return render();
  }
  edit(splitEdge(wizard.room, area, point), 'Point added · move it with the arrow keys');
  wizard.edit.point = point + 1;
  render();
  focusHandle(area, point + 1);
}

function undo() {
  const previous = wizard.edit.history.pop();
  if (!previous) return;
  change(previous);
  if (!areasOf(previous).includes(wizard.edit.area)) wizard.edit.area = areasOf(previous).at(-1) ?? null;
  wizard.edit.point = null;
  page.toast = null;
  page.note = 'Undone';
  page.blocked = false;
  render();
}

function pointerAt(event) {
  const rect = page.el.frame.getBoundingClientRect();
  return { p: { x: 1 - (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }, size: { w: rect.width, h: rect.height } };
}

function onPointerDown(event) {
  if (wizard.step !== 3 || event.button !== 0) return;
  const { p, size } = pointerAt(event);
  const hit = hitTest(wizard.room, p, size, wizard.edit.area);
  page.hover = null;
  if (!hit) return select(wizard.edit.area);
  if (hit.edge) {
    if (areaPoints(wizard.room, hit.area).length >= MAX_POINTS) {
      page.note = `${MAX_POINTS} points is the most`;
      return render();
    }
    edit(insertPoint(wizard.room, hit.area, hit.edge.index, hit.edge.point), 'Point added · drag it into place');
    Object.assign(wizard.edit, { area: hit.area, point: hit.edge.index });
    page.drag = { moved: true };
  } else if (hit.point !== undefined) {
    select(hit.area, hit.point);
    page.drag = { moved: false };
  } else return select(hit.area);
  page.el.frame.setPointerCapture(event.pointerId);
  event.preventDefault();
  render();
}

function onPointerMove(event) {
  if (wizard.step !== 3 && wizard.step !== 4) return;
  const { p, size } = pointerAt(event);
  const { area, point } = wizard.edit;
  if (wizard.step === 3 && page.drag) {
    if (!page.drag.moved) edit(wizard.room, 'Point selected · drag it, or press Delete');
    page.drag.moved = true;
    change(movePoint(wizard.room, area, point, p));
    if (wizard.edit.fresh === area) wizard.edit.fresh = null;
    return render();
  }
  const hit = hitTest(wizard.room, p, size, wizard.step === 3 ? area : null);
  if (wizard.step === 4) {
    page.hover = typeof hit?.area === 'number' ? hit.area : null;
    page.el.frame.dataset.cursor = page.hover === null ? '' : 'pick';
  } else {
    page.hover = hit;
    page.el.frame.dataset.cursor = !hit ? '' : hit.edge ? 'add' : hit.point !== undefined ? 'grab' : 'pick';
  }
  render();
}

function onPointerUp() {
  page.drag = null;
}

function onContextMenu(event) {
  if (wizard.step !== 3) return;
  event.preventDefault();
  const { p, size } = pointerAt(event);
  const hit = hitTest(wizard.room, p, size, wizard.edit.area);
  if (hit?.point === undefined) return;
  Object.assign(wizard.edit, { area: hit.area, point: hit.point });
  removeSelectedPoint();
}

function onPictureClick(event) {
  if (wizard.step !== 4 || event.target.closest('button')) return;
  const { p, size } = pointerAt(event);
  const hit = hitTest(wizard.room, p, size, null);
  if (typeof hit?.area === 'number') pickWashroom(hit.area);
}

function onKey(event) {
  if (wizard.step !== 3 || event.target.matches('input')) return;
  const { area, point } = wizard.edit;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    return undo();
  }
  if (point === null) return;
  const onHandle = Boolean(event.target.closest('.cs-handle'));
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    return removeSelectedPoint(onHandle);
  }
  if (onHandle && (event.key === 'Insert' || event.key === '+')) {
    event.preventDefault();
    return addPointAfter(area, point);
  }
  if (event.key === 'Escape') return select(area);
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!step || !onHandle) return;
  event.preventDefault();
  // The picture is mirrored, so a nudge to the right on screen is a step left in the camera's own frame.
  const { width: w, height: h } = page.el.frame.getBoundingClientRect();
  const px = event.shiftKey ? NUDGE_FAR_PX : NUDGE_PX;
  const at = areaPoints(wizard.room, area)[point];
  edit(movePoint(wizard.room, area, point, { x: at.x - (step[0] * px) / w, y: at.y + (step[1] * px) / h }), 'Point selected · drag it, or press Delete');
  render();
}

function pickWashroom(door) {
  change({ ...wizard.room, washroom: door });
  render();
}

function nameDoor(door, name) {
  change({ ...wizard.room, doors: wizard.room.doors.map((d, i) => (i === door ? { ...d, name } : d)) });
}

function act(button) {
  const [action, arg] = button.dataset.act.split(':');
  const n = Number(arg);
  const actions = {
    back: goBack,
    next: finishStep,
    retry: startCamera,
    model: () => {
      page.modelLoad = loadModel(page);
    },
    download: downloadYolo,
    remap: restartMap,
    'by-hand': () => {
      wizard.done.add(2);
      enterStep(3);
    },
    'washroom-yes': () => pickWashroom(0),
    name: () => {
      if (NAMES.includes(button.textContent)) {
        nameDoor(n, button.textContent);
        page.naming = null;
      } else page.naming = n;
      render();
      page.root.querySelector('.cs-name input')?.focus();
    },
    pick: () => pickWashroom(n),
    select: () => select(arg === 'bed' ? 'bed' : n),
    'add-bed': () => {
      edit(addBed(wizard.room), 'New bed area · drag its corners into place');
      Object.assign(wizard.edit, { area: 'bed', point: null, fresh: 'bed' });
    },
    'add-door': () => {
      edit(addDoor(wizard.room), 'New door · drag its corners into place');
      const door = wizard.room.doors.length - 1;
      Object.assign(wizard.edit, { area: door, point: null, fresh: door });
    },
    undo,
    delete: () => {
      edit(deleteArea(wizard.room, wizard.edit.area), 'Deleted · Undo brings it back');
      Object.assign(wizard.edit, { area: areasOf(wizard.room).at(-1) ?? null, point: null });
    },
    skip: () => finishTask(TASKS[n], 'skip'),
    redo: () => finishTask(TASKS[n], 'todo'),
    rerun: () => rerun(n),
    'start-over': startOver,
    close: () => page.ctx.navigate('#/settings'),
  };
  actions[action]();
  render();
}

const row = (key, state, label, detail, extra = {}) => ({ key, state, label, detail, ...extra });
const button = (act, label, iconName, kind = 'ghost', disabled = false) => ({ key: act, act, label, icon: iconName, kind, disabled });
const next = (disabled, label = 'Next', iconName = 'arrow') => button('next', label, iconName, 'primary', disabled);

function shapesOf(room, look) {
  const shapes = [];
  if (room.bed) shapes.push({ key: 'bed', area: 'bed', points: room.bed, ...look('bed') });
  for (const i of doorOrder(room)) shapes.push({ key: `door${i}`, area: i, points: room.doors[i].points, ...look(i) });
  return shapes;
}

// Which model finds people: YOLO11 once downloaded, which takes far fewer chairs and blankets for someone, else the built-in one.
function trackerRow(p) {
  const name = 'Person detection';
  if (p.download === 'running') return row('tracker', 'busy', name, 'Downloading YOLO11 · about 12 MB');
  if (p.model === 'failed') return row('tracker', 'fail', name, "Didn't load", { side: { buttons: [button('model', 'Load again', 'retry')] } });
  if (p.model !== 'ready') return p.cam === 'live' ? row('tracker', 'busy', name, 'Loading…') : row('tracker', 'todo', name, 'Waits for the camera');
  if (p.perception.engine === 'yolo11-webgpu') return row('tracker', 'ok', name, 'YOLO11');
  if (p.perception.engine === 'yolo11-wasm') return row('tracker', 'warn', name, 'YOLO11 · slow without the GPU');
  const failed = p.download === 'failed';
  // The button names what it gets, so the line stays short enough to sit beside it.
  return row('tracker', failed ? 'warn' : 'ok', name, failed ? 'Download failed' : 'Built-in · more mistakes', { side: { buttons: [button('download', 'YOLO11', 'down')] } });
}

function checkView(p) {
  const problem = p.cam === 'failed' ? (PROBLEMS[p.problem] ?? STOPPED) : null;
  const live = p.cam === 'live';
  const lit = p.light >= MIN_LIGHT;
  const measured = live && p.lightAt > -Infinity;
  const ready = live && p.fps > 0 && measured && lit;
  return {
    inst: problem ? problem[0] : measured && !lit ? 'Turn a light on' : 'Check the picture',
    sub: problem ? 'Nothing to see yet.' : 'You should see your bed and the door. If not, turn the camera.',
    rows: [
      row('camera', problem ? 'fail' : live ? 'ok' : 'busy', 'Camera', problem ? problem[1] : live ? wizard.cameraName : p.cam === 'paused' ? 'Paused while this window is hidden' : 'Looking for it…'),
      row('picture', !live ? 'todo' : p.fps ? 'ok' : 'busy', 'Picture', !live ? 'Waits for the camera' : p.fps ? `${p.video.videoWidth}×${p.video.videoHeight} · ${p.fps} fps` : 'Checking the picture…'),
      row('light', !measured ? 'todo' : lit ? 'ok' : 'warn', 'Light', !measured ? 'Waits for the camera' : lit ? 'Enough to see you' : 'Too dark · turn a light on', { meter: measured ? p.light : null }),
      trackerRow(p),
    ],
    acts: problem ? [button('retry', 'Try again', 'retry', 'primary')] : [next(!ready)],
    why: problem ? problem[2] : measured && !lit ? 'The room is too dark to see a person. The reading updates live, so turn a lamp on and watch it pass.' : 'Looking for the camera, then checking the picture is clear and bright enough. Nothing is saved.',
    progress: [live, p.fps > 0, measured && lit].filter(Boolean).length / 3,
  };
}

function mapView(p) {
  const map = wizard.map;
  const { phase, check } = map;
  const waiting = phase === 'count';
  const looking = phase === 'empty' || phase === 'bed';
  const taken = !waiting && !looking;
  const elapsed = map.doorsMs ?? (map.doorsFrom ? Date.now() - map.doorsFrom : 0);
  // Shown while the question is out and someone not standing is still seen, through the pose model's short gaps.
  const checking = looking && check.askedAt !== null && check.since !== null;
  const checkMs = checking ? performance.now() - check.askedAt : 0;
  const emptyLine =
    waiting ? ['todo', 'After the countdown']
    : taken ? ['ok', 'Picture taken · you can come back']
    : checking ? ['busy', 'Checking with the local AI · about 20 s']
    : map.seen ? ['warn', 'Still see you · step out']
    : check.outcome === 'empty' ? ['ok', 'Nobody here · furniture fooled the camera']
    : phase === 'bed' ? ['ok', 'Nobody in view']
    : ['busy', 'Checking nobody is in view'];
  // A bed not seen after the camera moved leaves the old outline untrusted until it is confirmed by hand.
  const stale = map.bedResult === 'earlier' && wizard.room.moved;
  const bedLine = stale ? 'Not seen · confirm the old outline in step 3' : { found: 'Found · built-in detector', kept: 'Found · your outline is kept', earlier: 'Not seen · the earlier outline is kept', none: 'Not found · draw it in step 3' }[map.bedResult];
  const doorRow =
    phase === 'failed' ? row('doors', 'fail', 'Finding doors', DOOR_PROBLEMS[map.problem][0])
    : phase === 'done' ? row('doors', 'ok', 'Finding doors', `${map.found} found · local AI, ${clock(elapsed)}`)
    : phase === 'doors' ? row('doors', 'busy', 'Finding doors', `Local AI on this laptop · ${clock(elapsed)}`)
    : row('doors', 'todo', 'Finding doors', 'Local AI on this laptop, about 30 s');
  const doorsFound = phase === 'done';
  return {
    inst: phase === 'done' ? 'Room found' : phase === 'failed' ? 'No doors yet' : 'Step out of view',
    calm: phase === 'done',
    sub: phase === 'done' ? 'You can come back now.' : phase === 'failed' ? 'Try again, or add them by hand.' : "Leave the room or stand behind the camera. I'll map the empty room.",
    rows: [
      row('empty', emptyLine[0], 'Room empty', emptyLine[1]),
      row('bed', map.bedResult ? (map.bedResult === 'none' || stale ? 'warn' : 'ok') : phase === 'bed' ? 'busy' : 'todo', 'Finding the bed', bedLine ?? (phase === 'bed' ? 'Looking…' : 'Built-in detector, instant')),
      doorRow,
    ],
    // Without the local AI, trying again cannot help, so drawing the doors is the way on.
    acts:
      phase !== 'failed' ? [next(phase !== 'done'), button('remap', 'Start again', 'retry')]
      : map.problem === 'missing' ? [button('by-hand', 'Add doors by hand', 'plus', 'primary'), button('remap', 'Try again', 'retry')]
      : [button('remap', 'Try again', 'retry', 'primary'), button('by-hand', 'Add doors by hand', 'plus')],
    why: waiting ? 'Get out of the picture. When the count reaches 0 the camera checks the room is empty.'
      : checking ? 'The camera may be taking a chair or a blanket for you, so the local AI on this laptop is checking the picture. It is never kept.'
      : map.seen ? 'You are in view, so the room is not mapped yet. Step out and it carries on by itself.'
      : looking ? 'The built-in detector outlines the bed. It takes a moment.'
      : phase === 'doors' ? 'The local AI on this laptop is looking for doors in the empty room. It usually takes about 30 s. Only the shapes are kept, never a picture.'
      : phase === 'failed' ? DOOR_PROBLEMS[map.problem][1]
      : `Done: ${wizard.room.bed ? '1 bed' : 'no bed'} and ${plural(map.found, 'door')}. Next, check the shapes.`,
    status: looking && map.seen && check.outcome === 'missing' ? { kind: '', text: 'Fooled by furniture? Move it, or step 2 waits' } : null,
    count: waiting ? Math.max(1, COUNTDOWN_S - Math.floor((Date.now() - map.countFrom) / 1000)) : null,
    banner: looking && map.seen && !checking,
    bar:
      checking ? { label: 'Checking', p: Math.min(AI_BAR_MAX, checkMs / EMPTY_CHECK_USUAL_MS), value: clock(checkMs) }
      : phase === 'doors' || doorsFound ? { label: 'Doors', p: doorsFound ? 1 : Math.min(AI_BAR_MAX, elapsed / DOORS_USUAL_MS), value: clock(elapsed) }
      : null,
    // Only what this run found is drawn, as it is found.
    shapes: shapesOf(wizard.room, (area) => (area === 'bed' ? { look: 'bed', tag: 'Bed', tagIcon: 'bed', shown: Boolean(map.bedResult) } : { look: 'door', tag: `Door ${doorNumber(wizard.room, area)}`, tagIcon: 'door', shown: doorsFound })).filter((s) => s.shown),
    skeleton: true,
    progress: { count: 0.1, empty: 0.2, bed: 0.25, doors: 0.3 + 0.6 * Math.min(1, elapsed / DOORS_USUAL_MS), done: 1, failed: 0.6 }[phase],
  };
}

function namesView() {
  const room = wizard.room;
  const order = doorOrder(room);
  const set = room.washroom !== null;
  const doorLook = (i) => (i === room.washroom ? { look: 'wc', tag: 'Washroom', tagIcon: 'drop' } : set ? { look: page.hover === i || page.naming === i ? 'hov' : 'door', tag: room.doors[i].name, tagIcon: 'door' } : { look: page.hover === i ? 'hov' : 'ask', tag: `Door ${doorNumber(room, i)} · Washroom?`, tagIcon: 'door', tagLook: page.hover === i ? 'hov' : 'ask' });
  const shapes = shapesOf(room, (area) => (area === 'bed' ? { look: 'bed', tag: 'Bed', tagIcon: 'bed' } : { ...doorLook(area), pick: area }));
  if (!order.length) {
    return { inst: 'Add the doors', sub: 'No doors yet. Draw them in step 3.', rows: [], acts: [button('by-hand', 'Add doors by hand', 'plus', 'primary')], why: 'The alarm needs the washroom door to know when you leave for the washroom.', shapes, progress: 0.2 };
  }
  if (order.length === 1 && !set) {
    return {
      inst: 'Is this the washroom door?',
      sub: 'Only one door was found.',
      rows: [row('door0', 'ask', 'Door 1', 'The only door in the picture')],
      acts: [button('washroom-yes', 'Yes, washroom', 'check', 'primary'), button('by-hand', 'No, add it in step 3', 'arrow')],
      why: 'The alarm needs the washroom door to know when you leave for the washroom. If this is another door, add the washroom door by hand in step 3.',
      shapes,
      progress: 0.5,
    };
  }
  const others = order.filter((i) => i !== room.washroom);
  return {
    inst: !set ? 'Tap the washroom door' : others.length ? `Name the other door${others.length > 1 ? 's' : ''}` : 'Washroom door set',
    calm: set && !others.length,
    sub: set ? (others.length ? 'Optional. Pick a name or type your own.' : 'Tap another door to change it.') : 'The one you walk out of in the morning. Required.',
    rows: order.map((i) => {
      const label = `Door ${doorNumber(room, i)}`;
      if (!set) return row(`door${i}`, 'todo', label, 'Washroom?');
      if (i === room.washroom) return row(`door${i}`, 'ok', label, 'Washroom');
      const name = room.doors[i].name;
      return row(`door${i}`, NAMES.includes(name) && page.naming !== i ? 'ask' : 'ok', label, page.naming === i ? 'Type a name' : NAMES.includes(name) ? 'Optional' : name, { names: i });
    }),
    acts: [next(!set)],
    status: set ? null : { kind: '', text: 'Pick the washroom door to continue' },
    why: set ? `Door ${doorNumber(room, room.washroom)} is the washroom door. The other names only help you tell doors apart. Tap another door to change it.` : 'Tap the door you use for the washroom. The alarm watches it during the washroom task.',
    shapes,
    progress: set ? 1 : 0.4,
  };
}

function editView() {
  const room = wizard.room;
  const { area: selected, point, fresh } = wizard.edit;
  const problem = (area) => OUTLINE_PROBLEMS[outlineProblem(areaPoints(room, area))];
  const areas = [...(room.bed ? ['bed'] : []), ...doorOrder(room)];
  const firstBad = areas.map(problem).find(Boolean);
  const tagOf = (area) => (area === 'bed' ? ['Bed', 'bed'] : area === room.washroom ? ['Washroom', 'drop'] : [named(room, area) ? room.doors[area].name : `Door ${doorNumber(room, area)}`, 'door']);
  const hover = page.hover;
  const status =
    firstBad ? { kind: 'err', text: page.blocked ? `Fix the shape before leaving · ${firstBad[1]}` : `${firstBad[0]} · ${firstBad[1]}` }
    : page.note ? { kind: '', text: page.note }
    : hover?.edge ? { kind: '', text: 'Click to add a point here' }
    : room.moved ? { kind: 'warn', text: 'The camera moved · check each outline' }
    : null;
  return {
    inst: room.moved ? 'Check every shape' : 'Check the shapes',
    sub: room.moved ? 'The camera moved. Drag points onto the bed and doors as they are now.' : "Fix any that are wrong: drag a point, add a door, or delete one that isn't a door.",
    rows: areas.map((area) =>
      row(`area${area}`, problem(area) ? 'fail' : fresh === area ? 'ask' : 'ok', areaName(room, area), problem(area)?.[0] ?? (fresh === area ? 'Drag its points into place' : plural(areaPoints(room, area).length, 'point')), { sel: area === selected, select: area }),
    ),
    tools: [
      button('add-bed', 'Bed area', 'plus', 'ghost', Boolean(room.bed)),
      button('add-door', 'Door', 'plus', 'ghost', (room.doors?.length ?? 0) >= MAX_DOORS),
      button('undo', 'Undo', 'undo', 'ghost', !wizard.edit.history.length),
      button('delete', 'Delete', 'trash', 'ghost', selected === null),
    ],
    acts: [next(Boolean(firstBad), 'Looks right', 'check')],
    status,
    hints: true,
    why: 'Shapes are outlines in the camera picture, with as many points as you need. The alarm checks your hips against the bed outline and your path against the washroom door.',
    shapes: shapesOf(room, (area) => {
      const [tag, tagIcon] = tagOf(area);
      const handles = { handles: area === selected, selPoint: area === selected ? point : null };
      if (problem(area)) return { look: 'bad', tag: `${tag} · ${problem(area)[0].toLowerCase()}`, tagIcon: 'x', tagLook: 'bad', ...handles };
      return { look: area === selected ? 'sel' : 'edit', tag, tagIcon, tagLook: area === room.washroom ? 'wc' : '', ...handles };
    }),
    plus: hover?.edge && hover.area === selected && !page.drag ? hover.edge.point : null,
    hoverPoint: hover?.point !== undefined ? `${hover.area}:${hover.point}` : null,
    progress: 0.5,
  };
}

function roomCheckView(p) {
  const room = wizard.room;
  const task = activeTask();
  const t = p.task;
  // What a morning trusts: no outline at all while the map is flagged as moved.
  const bed = bedZone(room);
  const door = washroomDoor(room);
  const movedLine = ['fail', 'The camera moved · confirm the outlines in step 3'];
  const all = TASKS.every((k) => wizard.tasks[k] === 'ok');
  const state = (k) => (wizard.tasks[k] === 'ok' ? 'ok' : wizard.tasks[k] === 'skip' ? 'skip' : k === task ? 'ask' : 'todo');
  const side = (k) => ({ buttons: [k === task ? button(`skip:${TASKS.indexOf(k)}`, 'Skip') : wizard.tasks[k] !== 'todo' ? button(`redo:${TASKS.indexOf(k)}`, 'Retry', 'retry') : null].filter(Boolean) });
  const holding = t.held > 0 && (t.verdict === 'yes' || t.verdict === 'away');
  const lieLine = !bed ? (room.moved ? movedLine : ['fail', 'No bed outline · draw one in step 3']) : t.verdict === 'outside' ? ['warn', 'Hips outside the bed area · move onto it'] : holding ? ['ask', `Lying inside the bed area · ${seconds(t.held)} of 5 s`] : ['ask', 'Waiting for you to lie down'];
  const standLine =
    t.verdict === 'onBed' ? ['warn', 'On the bed · stand clear of it']
    : t.verdict === 'chair' ? ['warn', "Move the chair aside · it's hiding your legs"]
    : t.verdict === 'legsHidden' ? ['warn', "Something's hiding your legs · move it aside"]
    : holding ? ['ask', `Standing · ${seconds(t.held)} of 5 s`]
    : ['ask', 'Get up, knees in view'];
  const walkLine = !door ? (room.moved ? movedLine : ['fail', 'No washroom door · set it in step 4']) : t.walk.awaySinceMs !== null ? ['ask', 'Out of view · come back'] : t.missed ? ['warn', 'Not by the washroom door · go again'] : ['ask', 'Walk to the washroom door'];
  const line = (k, live, done) => (wizard.tasks[k] === 'ok' ? ['ok', done] : wizard.tasks[k] === 'skip' ? ['skip', 'Skipped · retry any time'] : k === task ? live : ['todo', 'Next']);
  const lines = { lie: line('lie', lieLine, 'Lying inside the bed area'), stand: line('stand', standLine, 'Standing, knees in view'), walk: line('walk', walkLine, 'Out through the washroom door and back') };
  const why = {
    lie: t.verdict === 'outside' ? 'Your hips are outside the bed outline, so this would not count as in bed. Move onto the bed, or fix the outline in step 3.' : holding ? 'Seen lying with your hips inside the bed outline. Hold it.' : 'The camera checks that lying down inside the bed outline is seen as "in bed".',
    stand: 'Standing anywhere outside the bed counts, as long as the camera sees your knees.',
    walk: t.missed ? 'You left away from the washroom door, so a morning would not count it. Go again through that door, or fix its outline in step 3.' : 'A quick walk out and back is enough here. In the morning the washroom task still needs 3 minutes away.',
  };
  const hip = task === 'lie' && bed && (t.verdict === 'yes' || t.verdict === 'outside') && t.person ? { at: mirrored(hipCentre(t.person)), ok: t.verdict === 'yes' } : null;
  return {
    inst: task ? { lie: 'Lie in bed for 5 seconds', stand: 'Stand up for 5 seconds', walk: 'Walk out and back' }[task] : all ? 'All three done' : 'Checks done',
    calm: !task,
    sub: task ? { lie: 'Like you would when it rings.', stand: 'Anywhere outside the bed, knees in view.', walk: 'Through the washroom door, then back.' }[task] : all ? "That's everything the alarm needs." : 'Skipped checks can be retried any time.',
    rows: [
      row('lie', state('lie') === 'ask' ? lines.lie[0] : state('lie'), 'Lie in bed', lines.lie[1], { side: side('lie') }),
      row('stand', state('stand') === 'ask' ? lines.stand[0] : state('stand'), 'Stand up', lines.stand[1], { side: side('stand') }),
      row('walk', state('walk') === 'ask' ? lines.walk[0] : state('walk'), 'Washroom door and back', lines.walk[1], { side: side('walk') }),
    ],
    acts: [next(Boolean(task))],
    why: task ? why[task] : 'Everything the alarm needs is set. Next is the summary.',
    bar: holding && task !== 'walk' ? { label: task === 'lie' ? 'Lying' : 'Standing', p: t.held / TASK_HOLD_MS, value: `${seconds(t.held)} s` } : null,
    shapes: shapesOf(room, (area) => {
      if (area === 'bed') return { look: task === 'lie' ? 'task' : 'bed', tag: 'Bed', tagIcon: 'bed' };
      if (area === room.washroom) return { look: task === 'walk' ? 'task' : 'wc', tag: 'Washroom', tagIcon: 'drop', tagLook: 'wc' };
      return { look: 'door', tag: room.doors[area].name, tagIcon: 'door' };
    }),
    hip,
    skeleton: true,
    progress: TASKS.filter((k) => wizard.tasks[k] !== 'todo').length / TASKS.length,
  };
}

function summaryView() {
  const room = wizard.room;
  const doors = room.doors ?? [];
  const order = doorOrder(room);
  const names = room.washroom === null ? null : [room.washroom, ...order.filter((i) => i !== room.washroom)].map((i) => doorName(room, i)).join(' · ');
  const ok = TASKS.filter((k) => wizard.tasks[k] === 'ok').length;
  const skipped = TASKS.filter((k) => wizard.tasks[k] === 'skip').length;
  const lines = [
    [true, wizard.lightPct === null ? wizard.cameraName || 'Checked earlier' : `${wizard.cameraName} · light ${wizard.lightPct}%`],
    [Boolean(room.bed) && doors.length > 0, `${room.bed ? '1 bed' : 'No bed'} · ${plural(doors.length, 'door')}`],
    room.moved ? [false, 'The camera moved · confirm the outlines'] : [Boolean(room.bed), room.bed ? `${plural(room.bed.length, 'point')} on the bed` : 'No bed outline'],
    [Boolean(names), names ?? 'Washroom door not set'],
    // A run that skipped step 5 has no tasks to count; the saved time stamp says whether an earlier run passed them all.
    wizard.done.has(5) ? [ok === TASKS.length, `${ok} of ${TASKS.length} done${skipped ? ` · ${skipped} skipped` : ''}`] : room.checkedAt ? [true, `${TASKS.length} of ${TASKS.length} done`] : [false, 'Not done yet'],
  ];
  return {
    inst: 'Room mapped',
    calm: true,
    sub: 'The alarm uses these shapes. Only shapes are kept, never a picture.',
    rows: STEPS.map((name, i) => row(`sum${i}`, lines[i][0] ? 'ok' : 'warn', name, lines[i][1], { line: true, side: { buttons: [button(`rerun:${i + 1}`, 'Re-run', 'retry')] } })),
    acts: [button('close', 'Close', 'check', 'primary'), button('start-over', 'Start over', 'retry')],
    why: 'Each shape is tagged with what the alarm uses it for. Re-run any step if the camera moves or the room changes.',
    shapes: shapesOf(room, (area) => (area === 'bed' ? { look: 'bed', tag: 'Bed', tagIcon: 'bed' } : area === room.washroom ? { look: 'wc', tag: 'Washroom', tagIcon: 'drop', tagLook: 'wc' } : { look: 'door', tag: room.doors[area].name, tagIcon: 'door' })),
  };
}

function view(p) {
  const v = [null, checkView, mapView, editView, namesView, roomCheckView, summaryView][wizard.step](p);
  const model = wizard.step === 2 || wizard.step === 5 ? p.model : 'ready';
  if (p.cam === 'live' && model !== 'ready') {
    v.status = model === 'failed' ? { kind: 'err', text: 'The pose model did not load · load it again' } : { kind: '', text: 'Loading the pose model…' };
    if (model === 'failed') v.acts = [...v.acts, button('model', 'Load again', 'retry')];
  }
  if (wizard.saveError) v.status = { kind: 'err', text: wizard.saveError };
  return v;
}

// Keeps one node per key, in order, so a focused control or a running transition survives every redraw.
function keyed(parent, items, make, update) {
  const keys = new Set(items.map((item) => item.key));
  for (const node of [...parent.children]) if (!keys.has(node.dataset.key)) node.remove();
  const nodes = new Map([...parent.children].map((node) => [node.dataset.key, node]));
  items.forEach((item, i) => {
    let node = nodes.get(item.key);
    if (!node) {
      node = make(item);
      node.dataset.key = item.key;
    }
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
    update(node, item);
  });
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setClass(node, name) {
  if (node.getAttribute('class') !== name) node.setAttribute('class', name);
}

const MARK_CLASS = { ok: 'pass', fail: 'fail', busy: 'run', ask: 'ask', warn: 'warn', skip: 'skip', todo: '' };

function makeButton() {
  return Object.assign(document.createElement('button'), { type: 'button' });
}

// Tools and row buttons lead with their icon ("+ Door"); the step's actions end with it ("Next →").
function updateButton(node, spec) {
  setClass(node, `btn${spec.kind === 'primary' ? '' : ' ghost'}`);
  node.dataset.act = spec.act;
  node.disabled = spec.disabled;
  const mark = spec.icon ? icon(spec.icon) : '';
  const html = spec.tool ? `${mark}${spec.label}` : `${spec.label}${mark}`;
  if (node.dataset.html !== html) {
    node.innerHTML = html;
    node.dataset.html = html;
  }
}

function makeRow(spec) {
  const node = document.createElement('div');
  const label = spec.select === undefined ? 'span' : 'button';
  node.innerHTML = `<span class="mk"><svg class="i ck" aria-hidden="true"><use href="#cs-check"/></svg><svg class="i xx" aria-hidden="true"><use href="#cs-x"/></svg></span><${label} class="cs-rl"><b></b><small></small><span class="cs-meter"><span class="cs-track"><i></i><i class="cs-floor"></i></span><b></b></span></${label}><span class="cs-side"></span>`;
  if (spec.select !== undefined) {
    const pick = node.querySelector('.cs-rl');
    pick.type = 'button';
    pick.dataset.act = `select:${spec.select}`;
  }
  node.querySelector('.cs-floor').style.left = `${MIN_LIGHT * 100}%`;
  return node;
}

function updateRow(node, spec) {
  setClass(node, `cs-row ${MARK_CLASS[spec.state]}${spec.sel ? ' sel' : ''}${spec.line ? ' line' : ''}`);
  const [name, detail] = node.querySelector('.cs-rl').children;
  setText(name, spec.label);
  setText(detail, spec.detail);
  const meter = node.querySelector('.cs-meter');
  meter.hidden = spec.meter === undefined || spec.meter === null;
  if (!meter.hidden) {
    meter.querySelector('i').style.transform = `scaleX(${Math.min(1, spec.meter)})`;
    setText(meter.querySelector('b'), `${Math.round(spec.meter * 100)}%`);
  }
  const side = node.querySelector('.cs-side');
  if (spec.names !== undefined) return updateNames(side, spec.names);
  keyed(side, spec.side?.buttons ?? [], makeButton, (b, s) => updateButton(b, { ...s, tool: true }));
}

// A door's name: Balcony or Other in one tap, or a name they type, which the picture's tag follows as they type.
function updateNames(side, door) {
  const name = wizard.room.doors[door].name;
  const mode = page.naming === door ? 'type' : NAMES.includes(name) ? 'pick' : 'named';
  const signature = `${door}:${mode}:${mode === 'pick' ? name : ''}`;
  if (side.dataset.signature !== signature) {
    side.dataset.signature = signature;
    const label = `Door ${doorNumber(wizard.room, door)} name`;
    if (mode === 'type') {
      side.innerHTML = `<label class="cs-name"><input class="fld" maxlength="${MAX_DOOR_NAME}" spellcheck="false" aria-label="${label}"><small></small></label>`;
      const input = side.querySelector('input');
      input.value = NAMES.includes(name) ? '' : name;
      input.addEventListener('input', () => {
        nameDoor(door, input.value.trim() || DEFAULT_DOOR_NAME);
        render();
      });
      const close = () => {
        if (page?.naming !== door) return;
        page.naming = null;
        render();
      };
      input.addEventListener('keydown', (event) => event.key === 'Enter' && input.blur());
      input.addEventListener('blur', close);
    } else if (mode === 'pick') {
      side.innerHTML = `<span class="seg" role="group" aria-label="${label}">${[...NAMES, 'Name…'].map((n) => `<button type="button" data-act="name:${door}" aria-pressed="${n === name}">${n}</button>`).join('')}</span>`;
    } else side.innerHTML = `<button type="button" class="btn ghost" data-act="name:${door}">Rename</button>`;
  }
  const input = side.querySelector('input');
  if (input) setText(side.querySelector('small'), `${input.value.length} / ${MAX_DOOR_NAME}`);
}

function renderSteps(p) {
  const steps = p.el.steps;
  setText(p.el.back.lastElementChild, wizard.step === 1 ? 'Settings' : 'Back');
  steps.forEach((li, i) => {
    const step = i + 1;
    const now = step === wizard.step;
    setClass(li, `cs-step${now ? ' now' : wizard.done.has(step) ? ' done' : ''}`);
    if (now) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
    const fill = now ? (p.progress ?? 0) : wizard.done.has(step) ? 1 : 0;
    li.querySelector('.cs-sbar i').style.transform = `scaleX(${fill})`;
  });
}

function renderPanel(p, v) {
  const { inst, sub } = p.el;
  if (inst.textContent !== v.inst) {
    inst.textContent = v.inst;
    if (!reducedMotion()) inst.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  inst.classList.toggle('calm', Boolean(v.calm));
  setText(sub, v.sub);
  keyed(p.el.rows, v.rows, makeRow, updateRow);
  p.el.acts.classList.toggle('editing', Boolean(v.tools));
  keyed(p.el.acts, [...(v.tools ?? []).map((t) => ({ ...t, key: `tool-${t.act}`, tool: true })), ...v.acts], makeButton, updateButton);
}

function makeShape() {
  return document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
}

function updateShape(node, spec) {
  setClass(node, `cs-shape ${spec.look}`);
  const points = spec.points.map((q) => `${q.x.toFixed(4)},${q.y.toFixed(4)}`).join(' ');
  if (node.getAttribute('points') !== points) node.setAttribute('points', points);
}

function makeMark(spec) {
  return document.createElement(spec.kind === 'tag' && spec.pick === undefined ? 'span' : spec.kind === 'tag' || spec.kind === 'handle' ? 'button' : 'i');
}

function updateMark(node, spec) {
  node.style.left = `${spec.at.x * 100}%`;
  node.style.top = spec.kind === 'tag' ? `max(${spec.at.x < PLATE_SHARE ? TAG_UNDER_PLATE_REM : TAG_TOP_REM}rem, ${spec.at.y * 100}%)` : `${spec.at.y * 100}%`;
  if (spec.kind === 'tag') {
    node.style.setProperty('--x', spec.at.x);
    setClass(node, `cs-tag ${spec.look ?? ''}`);
    const html = `${icon(spec.icon)}<span></span>`;
    if (node.dataset.icon !== spec.icon) {
      node.innerHTML = html;
      node.dataset.icon = spec.icon;
    }
    setText(node.lastElementChild, spec.text);
    if (spec.pick !== undefined) {
      node.type = 'button';
      node.dataset.act = `pick:${spec.pick}`;
      node.setAttribute('aria-label', `${spec.text}: make this the washroom door`);
    }
  } else if (spec.kind === 'handle') {
    node.type = 'button';
    setClass(node, `cs-handle${spec.selected ? ' sel' : ''}${spec.hover ? ' hv' : ''}`);
    node.dataset.area = spec.area;
    node.dataset.point = spec.point;
    node.setAttribute('aria-label', spec.label);
    node.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Delete Insert');
  } else setClass(node, spec.className);
}

// A tag sits at the outline's top left as seen, on the mirrored picture.
const tagSpot = (points) => points.map(mirrored).reduce((best, q) => (q.x + 2 * q.y < best.x + 2 * best.y ? q : best));

function renderPicture(p, v) {
  const live = p.cam === 'live';
  p.el.pic.classList.toggle('live', live);
  keyed(p.el.shapes, v.shapes ?? [], makeShape, updateShape);
  const marks = [];
  for (const shape of v.shapes ?? []) {
    // A tag that picks the washroom door is a button; a plain one is not, so the two never share a node.
    const picks = shape.pick !== undefined;
    marks.push({ key: `tag-${shape.key}${picks ? '-pick' : ''}`, kind: 'tag', at: tagSpot(shape.points), text: shape.tag, icon: shape.tagIcon, look: shape.tagLook ?? (shape.look === 'wc' ? 'wc' : ''), pick: shape.pick });
    if (!shape.handles) continue;
    shape.points.forEach((q, i) => {
      marks.push({ key: `pt-${shape.key}-${i}`, kind: 'handle', at: mirrored(q), area: shape.area, point: i, selected: shape.selPoint === i, hover: v.hoverPoint === `${shape.area}:${i}`, label: `${areaName(wizard.room, shape.area)}, point ${i + 1} of ${shape.points.length}` });
    });
  }
  if (v.hip) marks.push({ key: 'hip', kind: 'dot', at: v.hip.at, className: `cs-hip${v.hip.ok ? ' ok' : ''}` });
  if (v.plus) marks.push({ key: 'plus', kind: 'dot', at: mirrored(v.plus), className: 'cs-plus' });
  keyed(p.el.marks, marks, makeMark, updateMark);

  const pose = v.skeleton && live ? p.pose : null;
  const points = pose?.map((q) => ({ x: q.x, y: q.y, seen: q.visibility > MIN_VISIBILITY }));
  const at = (q) => `${q.x.toFixed(4)} ${q.y.toFixed(4)}`;
  const bones = points ? BONES.filter(([a, b]) => points[a].seen && points[b].seen).map(([a, b]) => `M${at(points[a])}L${at(points[b])}`).join('') : '';
  const joints = points ? JOINTS.filter((i) => points[i].seen).map((i) => `M${at(points[i])}h0`).join('') : '';
  if (p.el.bones.getAttribute('d') !== bones) p.el.bones.setAttribute('d', bones);
  if (p.el.joints.getAttribute('d') !== joints) p.el.joints.setAttribute('d', joints);

  const summary = wizard.step === SUMMARY;
  setText(p.el.plate.lastElementChild, summary ? 'Camera off · only the shapes are kept' : 'Live · mirrored');
  p.el.plate.classList.toggle('on', live || summary);
  p.el.count.classList.toggle('on', v.count !== null && v.count !== undefined);
  if (v.count) setText(p.el.count.lastElementChild, String(v.count));
  p.el.banner.classList.toggle('on', Boolean(v.banner));

  const message = summary ? null : p.cam === 'starting' || p.cam === 'idle' ? ['cam', 'Starting camera', ''] : p.cam === 'paused' ? ['camoff', 'Camera paused', 'It stays off while this window is hidden.'] : p.cam === 'failed' ? ['camoff', 'Camera off', 'Nothing was saved.'] : null;
  p.el.msg.classList.toggle('on', Boolean(message));
  if (message) {
    p.el.msg.querySelector('use').setAttribute('href', `#cs-${message[0]}`);
    setText(p.el.msg.children[1], message[1]);
    setText(p.el.msg.children[2], message[2]);
  }
  const toast = wizard.step === 3 ? p.toast : null;
  p.el.toast.classList.toggle('on', Boolean(toast));
  if (toast) {
    p.el.toast.classList.toggle('flip', toast.spot.x > 0.5);
    p.el.toast.style.left = `${toast.spot.x * 100}%`;
    p.el.toast.style.top = `${toast.spot.y * 100}%`;
  }
}

function renderFoot(p, v) {
  setText(p.el.text, v.why);
  setText(p.el.status, v.status?.text ?? '');
  setClass(p.el.status, `cs-status ${v.status?.kind ?? ''}`);
  p.el.bar.classList.toggle('on', Boolean(v.bar));
  if (v.bar) {
    setText(p.el.bar.firstElementChild, v.bar.label);
    p.el.bar.querySelector('i').style.transform = `scaleX(${v.bar.p})`;
    setText(p.el.bar.lastElementChild, v.bar.value);
  }
  p.el.hints.classList.toggle('on', Boolean(v.hints));
}

function render() {
  const p = page;
  if (!p?.el) return;
  const v = view(p);
  p.progress = v.progress;
  renderSteps(p);
  renderPanel(p, v);
  renderPicture(p, v);
  renderFoot(p, v);
}

// Redraws only what time alone changes: the count, the local AI's clocks and a toast running out.
function tick() {
  const map = wizard.map;
  const counting = wizard.step === 2 && (map?.phase === 'count' || map?.phase === 'doors' || Number.isFinite(map?.check.askedAt));
  if (wizard.step === 2 && map?.phase === 'count' && Date.now() - map.countFrom >= COUNTDOWN_S * 1000) map.phase = 'empty';
  const expired = page.toast && Date.now() - page.toast.at > TOAST_MS;
  if (expired) page.toast = null;
  if (counting || expired) render();
}

export function mount(container, ctx) {
  api = ctx.api;
  const root = document.createElement('section');
  root.className = 'cs';
  root.hidden = true;
  root.innerHTML = LAYOUT;
  container.append(root);
  const el = Object.fromEntries(
    Object.entries({ back: '.cs-back', inst: '.cs-inst', sub: '.cs-sub', rows: '.cs-rows', acts: '.cs-acts', pic: '.cs-pic', frame: '.cs-frame', shapes: '.cs-shapes', bones: '.cs-bones', joints: '.cs-joints', marks: '.cs-marks', plate: '.cs-plate', count: '.cs-count', banner: '.cs-banner', msg: '.cs-msg', toast: '.cs-toast', text: '.cs-text', status: '.cs-status', bar: '.cs-bar', hints: '.cs-hints' }).map(([k, sel]) => [k, root.querySelector(sel)]),
  );
  el.steps = [...root.querySelectorAll('.cs-step')];
  const p = { ctx, root, el, video: root.querySelector('video'), cam: 'idle', model: 'loading', download: null, light: 0, lightAt: -Infinity, fps: 0, frames: 0, framesSince: 0, pose: null, presence: startPresence(false), liveBed: null, hover: null, drag: null, naming: null, note: null, toast: null, cameraMatch: '' };
  page = p;
  resetTask();

  const onClick = (event) => {
    const target = event.target.closest('[data-act]');
    if (target && !target.disabled && root.contains(target)) act(target);
  };
  const onVisibility = () => {
    if (page !== p) return;
    if (document.hidden && p.stream) stopCamera('hidden');
    else if (!document.hidden && p.cam === 'paused') startCamera();
  };
  root.addEventListener('click', onClick);
  el.frame.addEventListener('pointerdown', onPointerDown);
  el.frame.addEventListener('pointermove', onPointerMove);
  el.frame.addEventListener('pointerup', onPointerUp);
  el.frame.addEventListener('pointercancel', onPointerUp);
  el.frame.addEventListener('pointerleave', () => {
    p.hover = null;
    render();
  });
  el.frame.addEventListener('contextmenu', onContextMenu);
  el.frame.addEventListener('click', onPictureClick);
  // A focused handle is the keyboard's way to pick a point.
  el.marks.addEventListener('focusin', (event) => {
    const handle = event.target.closest('.cs-handle');
    if (!handle) return;
    const area = handle.dataset.area === 'bed' ? 'bed' : Number(handle.dataset.area);
    const point = Number(handle.dataset.point);
    if (wizard.edit.area !== area || wizard.edit.point !== point) select(area, point);
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);
  p.timer = setInterval(tick, TICK_MS);

  (async () => {
    const [settings, room] = await Promise.all([getJson('/api/settings'), wizard.edited ? null : getJson('/api/room'), loadStyles('/camera-setup.css')]);
    if (page !== p) return;
    p.cameraMatch = settings?.cameraMatch ?? '';
    // A saved map that is whole opens on its summary; setup runs again from there by choice.
    const resumes = !wizard.room && room && roomComplete(room);
    if (room) wizard.room = room;
    wizard.room ??= emptyRoom();
    if (resumes) {
      wizard.done = new Set([1, 2, 3, 4]);
      wizard.step = SUMMARY;
    }
    root.hidden = false;
    enterStep(wizard.step, true);
  })();

  return {
    unmount() {
      clearInterval(p.timer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisibility);
      stopStream(p.stream);
      p.stream = null;
      p.perception?.close();
      if (page === p) page = null;
      ctx.setCameraState('off');
    },
  };
}
