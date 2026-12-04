// Test tonight: what to fix comes first, each with one action; passes and checks still to run fold into a quiet grid.
import { api, icon } from '../app-window.js';
import { findCamera, loadPerception, openCamera, stopStream } from '../camera-access.js';
import { EMPTY_CHECKLIST, updateChecklist } from '../camera-readings.js';
import { CHECKS, fixFor, fixLine, summarize } from '../check-rows.js';
import { hhmm, humanDate, sleepVerdict } from '../clock.js';
import { isActive } from '../logic/active.js';
import { seePeople, startPresence } from '../logic/presence.js';
import { bedZoneOrSeen, smoothBed } from '../logic/room.js';
import { pageLog } from '../log.js';
import { runWhen } from '../wording.js';

const SOUND_MS = 3000;
const LAMP_OFF_MS = 2000;
const MODEL_TIMEOUT_MS = 60_000;
const SEE_TIMEOUT_MS = 20_000;
const SERVER_IDS = CHECKS.filter((c) => c.server).map((c) => c.id);
const POSE_WORDS = { standing: 'standing', sitting: 'sitting', lying: 'lying down' };
// Hidden legs read as sitting, and a morning could not see them stand, so the line says what is in the way instead.
const sawYou = (seen) =>
  seen.blockedBy === 'chair' ? "Saw you · move the chair aside, it's hiding your legs"
  : seen.legsHidden ? "Saw you · something's hiding your legs, move it aside"
  : `Saw you ${POSE_WORDS[seen.state]}`;
const NO_CAMERA_FIX = 'Plug a camera in, then retest.';
// What a camera that will not open says, and what to do about it.
const CAMERA_ERRORS = {
  NotReadableError: ['Busy in another app', 'Close the app that is using the camera, then retest.'],
  NotAllowedError: ['Blocked for this window', "Allow the camera in Chrome's site settings, then retest."],
  NotFoundError: ['No camera found', NO_CAMERA_FIX],
  TimeoutError: ['The pose model took too long to load', 'Close other heavy apps so the laptop has room, then retest.'],
};
const NO_MODEL_FIX = 'Reopen NoSnooze, then retest.';
const BAD_SONG = "The song didn't play";
const BAD_SONG_FIX = 'Put a song that plays (mp3, m4a, ogg or wav) in the songs folder, then retest.';
const HIDDEN = 'Stopped while the window was hidden';
const CLOSED_FIX = 'Start NoSnooze again, then retest.';
// The checks only they can judge: what each Yes and No means.
const ANSWERS = { sound: ['Heard at alarm volume', 'Not heard'], lamp: ['Came back on by itself', 'Stayed off'], screen: ['Came back on by itself', 'Stayed dark'] };
// Checks that run in the page say what they are doing as they go, so they get a full row while they run.
const LIVE = new Set(['cameraPermission', 'cameraSees', 'sound', 'lamp', 'screen', 'sleep']);
// Well under the clock gap that reads as sleep, and gentle on Windows' log, which is read at each look.
const SLEEP_LOOK_MS = 5000;

const TEMPLATE = `<div class="test">
  <div class="phead">
    <div class="phd"><h1 class="lg" tabindex="-1">Test tonight</h1><button type="button" class="btn" data-el="run-all">${icon('play')}Run all</button></div>
    <p class="psub" data-el="sub">&nbsp;</p>
    <div class="mstrip tstrip" data-el="strip">${CHECKS.map(() => '<i></i>').join('')}</div>
  </div>
  <div class="pbody">
    <section class="sec" data-el="now" hidden><h2 class="st">Checking</h2><div class="rows" aria-live="polite"></div></section>
    <section class="sec" data-el="fix" hidden><h2 class="st r"><b></b></h2><div class="rows" aria-live="polite"></div></section>
    <section class="sec" data-el="quiet"><div class="st"><h2 data-el="quiet-count"></h2><button type="button" class="lnk end" data-el="details" aria-pressed="false">Show details</button></div><div class="okg"></div></section>
  </div>
</div>`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = pageLog('test');

export function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const rows = new Map(CHECKS.map((check) => [check.id, { ...check, state: 'todo', detail: check.idle, fixLine: null }]));
  const running = new Set();
  let settings = { cameraMatch: '', lampPort: null };
  let nextAt = null;
  let lastAt = null;
  let cameraCheck = null;
  let savePending = false;
  let sleepTimer = null;
  // The sleep test now running; only it may show or save a result.
  let sleepTest = null;
  let sound = null;
  // Set once the page is left, so a check still on its way never opens the camera for a page nobody sees.
  let gone = false;

  function button(label, onClick, { kind = 'ghost', lead, trail } = {}) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = `btn ${kind}`;
    node.innerHTML = lead ? icon(lead) : '';
    node.append(label);
    if (trail) node.insertAdjacentHTML('beforeend', icon(trail));
    node.addEventListener('click', onClick);
    return node;
  }

  const groupOf = (row) => (row.server ? 'server' : row.id.startsWith('camera') ? 'camera' : row.id);

  function actions(row) {
    // A room map is fixed in Camera setup, not by checking again.
    if (row.state === 'fail' && row.id === 'room') return [button('Open Camera setup', () => ctx.navigate('#/camera'), { trail: 'arrow' })];
    if (row.state === 'fail') return [button('Retest', () => retest(row), { lead: 'retry' })];
    if (row.state !== 'ask') return [];
    if (row.id === 'sleep') return [button('Sleep now', () => run('sleepNow'), { kind: 'chalk' }), button('Cancel', () => set('sleep', 'todo', row.idle))];
    const [yes, no] = ANSWERS[row.id];
    return [button('Yes', () => set(row.id, 'pass', yes), { kind: 'chalk' }), button('No', () => set(row.id, 'fail', no))];
  }

  // A full row: mark, name, one sentence, and its action.
  function fullRow(row) {
    const node = document.createElement('div');
    node.className = `fx ${row.state}`;
    node.dataset.id = row.id;
    node.innerHTML = `<span class="mk"><svg class="i ck"><use href="#i-check"/></svg><svg class="i xx"><use href="#i-x"/></svg></span><div><b></b><p></p></div><span class="act"></span>`;
    node.querySelector('b').textContent = row.name;
    node.querySelector('p').textContent = row.state === 'fail' ? fixLine(row.detail, row.fixLine) : row.detail;
    node.querySelector('.act').append(...actions(row));
    return node;
  }

  // A quiet cell: mark and name, its line only with details shown, and its own action when Run all leaves it out.
  function quietCell(row) {
    const node = document.createElement('div');
    node.className = `ok ${row.state}${row.fresh ? ' fresh' : ''}`;
    node.dataset.id = row.id;
    row.fresh = false;
    node.innerHTML = `<span class="cm">${row.state === 'pass' ? icon('check') : ''}</span><span class="nm"></span><span class="dt"></span>`;
    node.querySelector('.nm').textContent = row.name;
    node.querySelector('.dt').textContent = row.detail;
    if (row.state === 'todo' && row.action && !running.has(groupOf(row))) {
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'lnk go';
      go.textContent = row.action;
      go.addEventListener('click', () => run(groupOf(row)));
      node.append(go);
    }
    return node;
  }

  const isFull = (row) => row.state === 'fail' || row.state === 'ask' || (row.state === 'run' && LIVE.has(row.id));

  // Rows are drawn afresh on every change, so a focused button is found again by its row and label.
  function render() {
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const keep = focused?.closest('[data-id]') && [focused.closest('[data-id]').dataset.id, focused.textContent];
    const list = [...rows.values()];
    const now = list.filter((row) => isFull(row) && row.state !== 'fail');
    const fixes = list.filter((row) => row.state === 'fail');
    const quiet = list.filter((row) => !isFull(row));
    el('now').hidden = now.length === 0;
    el('now').querySelector('.rows').replaceChildren(...now.map(fullRow));
    el('fix').hidden = fixes.length === 0;
    el('fix').querySelector('b').textContent = `${fixes.length} to fix`;
    el('fix').querySelector('.rows').replaceChildren(...fixes.map(fullRow));
    el('quiet').hidden = quiet.length === 0;
    const { pass, todo } = summarize(quiet.map((row) => row.state));
    el('quiet-count').textContent = [pass && `${pass} pass`, todo && `${todo} to run`, quiet.length - pass - todo && `${quiet.length - pass - todo} checking`].filter(Boolean).join(' · ');
    el('quiet').querySelector('.okg').replaceChildren(...quiet.map(quietCell));
    [...el('strip').children].forEach((cell, i) => (cell.className = { ask: 'run', todo: '' }[list[i].state] ?? list[i].state));
    el('run-all').disabled = running.size > 0;
    renderSub();
    if (keep) [...root.querySelectorAll(`[data-id="${keep[0]}"] button`)].find((b) => b.textContent === keep[1])?.focus();
  }

  // Retesting takes the row out of the fixes, so the focus moves on to the next fix, or to the title after the last one.
  function retest(row) {
    const others = [...rows.values()].filter((other) => other.state === 'fail' && groupOf(other) !== groupOf(row));
    const next = others.find((other) => CHECKS.findIndex((c) => c.id === other.id) > CHECKS.findIndex((c) => c.id === row.id)) ?? others.at(-1);
    run(groupOf(row));
    (root.querySelector(`.fx[data-id="${next?.id}"] .btn`) ?? root.querySelector('h1')).focus();
  }

  function renderSub() {
    const run = lastAt ? `Last run ${runWhen(lastAt, new Date())}` : 'Not run yet';
    el('sub').textContent = `${run} · ${nextAt ? `next alarm ${humanDate(nextAt)}` : 'no alarm set'}`;
  }

  // Results settled in the same tick (all server rows at once) go out as one save.
  function saveSoon() {
    if (savePending) return;
    savePending = true;
    queueMicrotask(async () => {
      savePending = false;
      const results = [...rows.values()].map(({ id, state, detail }) => (state === 'pass' || state === 'fail' ? { id, state, detail } : { id, state: 'todo' }));
      ctx.setFixCount(results.filter((r) => r.state === 'fail').length);
      try {
        const { ok, data } = await api('PUT', '/api/checks/last', { results });
        if (ok) lastAt = new Date(data.at);
        renderSub();
      } catch {
        // The results still show here; only the record of the run is lost.
      }
    });
  }

  // Only a check that has just passed pops its mark; the rest are redrawn still. A page that was left shows and keeps nothing.
  function show(id, state, detail, fix = fixFor(id, detail)) {
    if (gone) return;
    const row = rows.get(id);
    Object.assign(row, { state, detail, fixLine: state === 'fail' ? fix : null, fresh: state === 'pass' && row.state !== 'pass' });
    render();
  }

  function set(id, state, detail, fix) {
    if (gone) return;
    show(id, state, detail, fix);
    if (state !== 'pass' && state !== 'fail') return;
    log.info('check', { id, state, detail });
    saveSoon();
  }

  async function call(path, body) {
    const { ok, data } = await api('POST', path, body);
    if (!ok) throw new Error(data.error);
  }

  async function runServer() {
    for (const id of SERVER_IDS) show(id, 'run', 'Checking…');
    try {
      const { ok, data } = await api('GET', '/api/checks');
      if (!ok) throw new Error(data.error);
      for (const result of data) if (SERVER_IDS.includes(result.id)) set(result.id, result.ok ? 'pass' : 'fail', result.detail);
    } catch {
      for (const id of SERVER_IDS) set(id, 'fail', 'NoSnooze is not running', CLOSED_FIX);
    }
  }

  const cameraPermission = async () => (await navigator.permissions.query({ name: 'camera' })).state;

  // The app window runs in the alarm's Chrome profile, so the grant stored here is the one the morning uses.
  async function runCamera() {
    show('cameraSees', 'todo', rows.get('cameraSees').idle);
    const { data: alarm } = await api('GET', '/api/alarm').catch(() => ({ data: null }));
    if (isActive(alarm)) return set('cameraSees', 'fail', 'An alarm has the camera', 'Retest once the alarm is over.');
    show('cameraPermission', 'run', 'Asking…');
    let permission = await cameraPermission();
    if (permission === 'prompt') {
      // "Allow this time" would be gone by the morning.
      show('cameraPermission', 'run', 'Choose “Allow while visiting the site”');
      try {
        stopStream(await navigator.mediaDevices.getUserMedia({ video: true }));
      } catch (error) {
        if (error.name === 'NotFoundError') return set('cameraPermission', 'fail', 'No camera to ask with', NO_CAMERA_FIX);
      }
      permission = await cameraPermission();
    }
    if (permission !== 'granted') return set('cameraPermission', 'fail', permission === 'denied' ? 'Blocked for this window' : 'Not allowed yet');
    set('cameraPermission', 'pass', 'Allowed');

    show('cameraSees', 'run', 'Looking for a camera…');
    const device = await findCamera(settings.cameraMatch).catch(() => null);
    if (!device) return set('cameraSees', 'fail', 'No camera found', NO_CAMERA_FIX);
    const match = settings.cameraMatch.trim();
    const named = !match || device.label.toLowerCase().includes(match.toLowerCase());
    await lookForPerson(device, named ? device.label : `${device.label} (no ${match})`);
  }

  // The time limit runs on the wall clock: animation frames stop in a hidden window.
  function watchForPerson(video, check, room) {
    return new Promise((resolve, reject) => {
      let list = EMPTY_CHECKLIST;
      let presence = startPresence(false);
      let liveBed = null;
      let frame;
      let timer;
      const finish = (seen) => {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        resolve(seen);
      };
      const step = (now) => {
        let detected;
        try {
          detected = check.perception.detect(now);
        } catch (error) {
          // Models that broke mid-check are a failed model, not an empty room.
          clearTimeout(timer);
          return reject(error);
        }
        const { poses, objects, bedPoses } = detected;
        liveBed = smoothBed(liveBed, objects);
        const seen = seePeople(presence, poses, { aspect: video.videoWidth / video.videoHeight, bed: bedZoneOrSeen(room, liveBed), objects, bedPoses, nowMs: now });
        presence = seen.tracker;
        // The check is whether the camera sees someone, so someone only taken to be in bed is not seen.
        list = updateChecklist(list, seen.unseenInBed ? 'away' : seen.state, true, now);
        if (list.person) return finish(seen);
        frame = requestAnimationFrame(step);
      };
      timer = setTimeout(() => finish(null), SEE_TIMEOUT_MS);
      check.stop = () => finish(null);
      frame = requestAnimationFrame(step);
    });
  }

  // The camera is on only for this check and only while the page is in front; it and the models are released as soon as either ends.
  async function lookForPerson(device, cameraName) {
    show('cameraSees', 'run', 'Camera on · nothing saved · loading the pose model');
    const check = { stream: null, perception: null, hidden: document.hidden, stop: () => {} };
    const stillShown = () => {
      if (check.hidden || gone) throw new Error(HIDDEN);
    };
    cameraCheck = check;
    try {
      // Where the bed is, so a body the pose model finds on an empty bed is not taken for them.
      const room = await api('GET', '/api/room').then(({ ok, data }) => (ok ? data : null), () => null);
      stillShown();
      check.stream = await openCamera(device);
      stillShown();
      ctx.setCameraState('on');
      const video = document.createElement('video');
      video.muted = true;
      video.srcObject = check.stream;
      await video.play();
      check.perception = await loadPerception(video, MODEL_TIMEOUT_MS);
      stillShown();
      show('cameraSees', 'run', 'Camera on · nothing saved · stand in view');
      const seen = await watchForPerson(video, check, room);
      stillShown();
      if (seen) set('cameraSees', 'pass', `${sawYou(seen)} · ${cameraName}`);
      else set('cameraSees', 'fail', `Nobody seen in ${SEE_TIMEOUT_MS / 1000} s · ${cameraName}`);
    } catch (error) {
      // A check cut short by leaving the page found nothing, so it is not recorded as a failure.
      if (gone) return;
      const [detail, fix] = CAMERA_ERRORS[error.name] ?? [error.message, error.message === HIDDEN ? 'Keep this window in front during the check, then retest.' : NO_MODEL_FIX];
      set('cameraSees', 'fail', detail, fix);
    } finally {
      stopStream(check.stream);
      check.perception?.close();
      if (cameraCheck === check) ctx.setCameraState('off');
      cameraCheck = null;
    }
  }

  function stopCameraCheck() {
    if (!cameraCheck) return;
    cameraCheck.hidden = true;
    stopStream(cameraCheck.stream);
    cameraCheck.stop();
  }

  function stopSound() {
    if (!sound) return;
    sound.audio.pause();
    URL.revokeObjectURL(sound.url);
    sound = null;
  }

  async function runSound() {
    show('sound', 'run', 'Playing…');
    try {
      await call('/api/checks/sound', {});
      const res = await fetch('/api/song');
      if (!res.ok) return set('sound', 'fail', 'No song to play', fixFor('songs'));
      const blob = await res.blob();
      // Nothing plays for a page that was left while the song loaded.
      if (gone) return;
      const url = URL.createObjectURL(blob);
      sound = { audio: new Audio(url), url };
      try {
        await sound.audio.play().catch(() => {
          throw new Error(BAD_SONG);
        });
        await wait(SOUND_MS);
      } finally {
        stopSound();
      }
      // Playing proves only that the page made sound; only they know it reached the speakers.
      show('sound', 'ask', 'Did you hear it?');
    } catch (error) {
      set('sound', 'fail', error.message, error.message === BAD_SONG ? BAD_SONG_FIX : undefined);
    } finally {
      // Their own volume comes back as soon as the sound is over, however it went.
      api('POST', '/api/checks/sound/done', {}).catch(() => {});
    }
  }

  // The lamp has to light by itself when power returns, which is all the relay can do at ring time.
  async function runLamp() {
    try {
      show('lamp', 'run', 'Switching off…');
      await call('/api/checks/lamp', { on: false });
      await wait(LAMP_OFF_MS);
      show('lamp', 'run', 'Switching on…');
      await call('/api/checks/lamp', { on: true });
      show('lamp', 'ask', 'Did the lamp come back on?');
    } catch (error) {
      set('lamp', 'fail', error.message, 'Check the relay and its port in Settings, then retest.');
    }
  }

  // They switch the screen off, and only they can see whether the server's call brought it back.
  async function runScreen() {
    try {
      show('screen', 'run', 'Turn the screen off with your screen-off key (Fn+F6). It comes back on in 10 s.');
      await call('/api/checks/screen', {});
      show('screen', 'ask', 'Did the screen come back on?');
    } catch (error) {
      set('screen', 'fail', error.message);
    }
  }

  // A new run, or leaving the page, ends the run before it: nothing it is still waiting for can show or be saved.
  function stopSleepTest() {
    clearTimeout(sleepTimer);
    sleepTest = null;
  }

  // Windows' log says whether it slept and what woke it. Only when the server can't read it does the clock judge, by the hole
  // a sleep leaves in it; the start is answered only after the server's early-failure window, which on a real sleep ends
  // after the wake, so the clock is first read before asking. Each look is measured from the end of the one before, so time
  // spent waiting for an answer never reads as sleep.
  async function sleepNow() {
    stopSleepTest();
    const test = {};
    sleepTest = test;
    show('sleep', 'run', 'Going to sleep…');
    const startedAt = Date.now();
    let failure = null;
    try {
      await call('/api/checks/sleep-test', {});
    } catch (error) {
      failure = error;
    }
    let lastLookAt = startedAt;
    let slept = false;
    const look = async () => {
      const clock = sleepVerdict(startedAt, lastLookAt, Date.now());
      slept ||= clock === 'slept';
      const log = await api('GET', '/api/checks/sleep-test').then(({ ok, data }) => (ok ? data : null), () => null);
      lastLookAt = Date.now();
      if (sleepTest !== test || gone) return;
      if (log && log.state !== 'waiting') return set('sleep', log.state, log.detail);
      if (!log && slept) return set('sleep', 'pass', `Slept and woke at ${hhmm(new Date(lastLookAt))}`);
      if (!log && failure) return set('sleep', 'fail', failure.message);
      if (!log && clock === 'awake') return set('sleep', 'fail', 'The laptop stayed awake');
      show('sleep', 'run', 'Asleep soon, wakes about 2 min later');
      sleepTimer = setTimeout(look, SLEEP_LOOK_MS);
    };
    if (sleepTest === test && !gone) await look();
  }

  const RUNNERS = {
    server: runServer,
    camera: runCamera,
    sound: runSound,
    lamp: runLamp,
    screen: runScreen,
    sleep: async () => show('sleep', 'ask', 'Sleeps about 2 min, then wakes. Save your work first.'),
    sleepNow,
  };

  async function run(group) {
    if (gone || running.has(group)) return;
    log.info('check start', { group });
    running.add(group);
    render();
    try {
      await RUNNERS[group]();
    } finally {
      running.delete(group);
      render();
    }
  }

  // Lamp, screen and sleep wait for them: two need their eyes, the other puts the laptop to sleep.
  async function runAll() {
    await Promise.all([run('server'), run('camera')]);
    await run('sound');
  }

  // Shown from the last run; a skipped lamp is shown, not saved, so opening the page never replaces the last run.
  async function load() {
    try {
      const [settingsRes, nextRes, lastRes] = await Promise.all([api('GET', '/api/settings'), api('GET', '/api/next'), api('GET', '/api/checks/last')]);
      settings = settingsRes.data;
      nextAt = nextRes.data.at ? new Date(nextRes.data.at) : null;
      lastAt = lastRes.data ? new Date(lastRes.data.at) : null;
      for (const result of lastRes.data?.results ?? []) {
        const row = rows.get(result.id);
        if (row && result.state !== 'todo') Object.assign(row, { state: result.state, detail: result.detail ?? row.idle, fixLine: result.state === 'fail' ? fixFor(row.id, result.detail) : null });
      }
    } catch {
      // Each check then reports the closed app itself.
    }
    if (!settings.lampPort && rows.get('lamp').state === 'todo') Object.assign(rows.get('lamp'), { state: 'pass', detail: 'Skipped, no lamp port set' });
    render();
  }

  const onVisibility = () => {
    if (document.hidden) stopCameraCheck();
  };
  el('run-all').addEventListener('click', runAll);
  el('details').addEventListener('click', () => {
    const shown = el('quiet').classList.toggle('details');
    el('details').setAttribute('aria-pressed', String(shown));
    el('details').textContent = shown ? 'Hide details' : 'Show details';
  });
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', stopCameraCheck);
  render();
  load().then(() => {
    // Settings' "Run the checks" opens this page asking for a run; the address is put back so a reload does not run it again.
    if (gone || !location.hash.endsWith('?run')) return;
    history.replaceState(null, '', '#/test');
    runAll();
  });

  return {
    unmount() {
      gone = true;
      stopCameraCheck();
      stopSound();
      stopSleepTest();
      document.removeEventListener('visibilitychange', onVisibility);
      removeEventListener('pagehide', stopCameraCheck);
    },
  };
}
