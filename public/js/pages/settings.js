// Settings: the alarm, tonight and your name beside the week, checks, thoughts and devices, and a footer that saves, or
// stops a ringing alarm.
import { api, hint, icon } from '../app-window.js';
import { lastStates, summarize } from '../check-rows.js';
import { hhmm, humanDate, parseTime } from '../clock.js';
import { isActive } from '../logic/active.js';
import { pickCamera } from '../logic/camera.js';
import { dateKey, nextAlarm, reminderFor } from '../logic/next-alarm.js';
import { restoreDraft } from '../settings-draft.js';
import { createVoice } from '../voice-player.js';
import { alarmLine, describeChanges, EXTRAS, runWhen, tonight } from '../wording.js';

const DAYS = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const BY_WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MODES = ['usual', 'skip', 'time'];
const COUNTDOWNS = [10, 30, 60];
const COUNTDOWN_KEY = 'nosnooze.rehearse-countdown';
const DEFAULT_TIME = '06:30';
const REFRESH_MS = 5000;
const PLAY_MS = 3000;
const SAVE_FILL_MS = 700;
const CONFIRM_MS = 4000;
const CLOSED = "NoSnooze isn't running. Open it again from the shortcut.";
const EXTRA_HINTS = {
  plan: 'One line you write the night before. It shows when you first stand, then it is cleared.',
  bedtime: 'The reminder comes 8 h 15 min before each ring: 8 h of sleep and 15 min to wind down.',
  squats: 'Adds 10 squats to the morning tasks, counted by the camera.',
  selfie: 'After the tasks, one photo from the same spot each morning. It stays on this laptop until you delete it.',
  voice: "A calm voice says each step, at your own laptop volume, and repeats it if you don't follow.",
};

const TEMPLATE = `<form class="settings" novalidate>
  <h1 class="vh" tabindex="-1">Settings</h1>
  <div class="cols">
    <div class="col when">
      <section class="sec">
        <div class="st"><h2>Next alarm</h2>
          <div class="end acts" data-el="entry" hidden>
            <div class="rwrap" data-el="rehearse">
              <button type="button" class="lnk" data-el="rehearse-open" aria-haspopup="dialog" aria-expanded="false">${icon('play')}Rehearse a morning</button>
              ${hint('Runs the real alarm now, after a short count. It is not counted.', 'end')}
              <div class="rpop" data-el="rpop" role="dialog" aria-label="Rehearse a morning">
                <p class="small">Starts in</p>
                <div class="seg" role="radiogroup" data-el="count-seg" aria-label="Starts in">
                  <i class="seg-ind"></i>
                  ${COUNTDOWNS.map((s) => `<label><input type="radio" name="count" value="${s}">${s} s</label>`).join('')}
                </div>
                <p class="rsay" data-el="rsay">Lie in bed during the count. Then the real ring and routine, and a re-check after 1 min. Nothing is counted.</p>
                <p class="rnote">This window closes while it runs.</p>
                <div class="acts"><button type="button" class="btn chalk" data-el="rehearse-start">${icon('play')}Start</button><button type="button" class="btn ghost" data-el="rehearse-cancel">Cancel</button></div>
              </div>
            </div>
            <p class="why" data-el="why" hidden></p>
            <button type="button" class="btn up" data-el="early" hidden>${icon('up')}I'm up · do it now</button>
          </div>
        </div>
        <div>
          <p class="lg hero" data-el="hero">&nbsp;</p>
          <p class="hline" data-el="line">&nbsp;</p>
        </div>
        <div class="tomorrow">
          <p class="small" data-el="word">Tomorrow</p>
          <div class="tm-row">
            <div class="seg" role="radiogroup" data-el="seg" aria-label="Tomorrow">
              <i class="seg-ind"></i>
              <label><input type="radio" name="mode" value="usual">Usual</label>
              <label><input type="radio" name="mode" value="skip">Skip</label>
              <label><input type="radio" name="mode" value="time">Other time</label>
            </div>
            <input class="fld t other" data-el="other" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="Other time">
          </div>
        </div>
      </section>
      <section class="sec">
        <div class="st"><h2>Tonight</h2>${hint('The reminder is a notification to leave the laptop on. A re-check rings 30 min after you finish.', 'up')}</div>
        <div class="t3" data-el="t3">
          <i class="base"></i>
          <span class="slp" data-el="sleep"></span>
          <span class="skipnote" data-el="skipnote"></span>
          <span class="stop s1" data-el="reminder-stop"><i></i><b>Reminder</b><input class="fld t" data-el="reminder" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="Reminder time"><span class="lg v" data-el="bedtime" hidden></span></span>
          <span class="stop s2 ring" data-el="ring"><i></i><b>Ring</b><span class="lg v" data-el="ring-t"></span></span>
          <span class="stop s3" data-el="recheck"><i></i><b>Re-check</b><span class="lg v" data-el="recheck-t"></span></span>
        </div>
        <div data-el="plan-row" hidden>
          <label class="small plan-l" for="settings-plan" data-el="plan-word">Tomorrow's plan</label>
          <input class="fld plan" id="settings-plan" data-el="plan" maxlength="120" autocomplete="off" placeholder="When the music drops, I will…">
        </div>
      </section>
      <section class="sec you">
        <h2 class="st"><label for="settings-name">Your name</label>${hint('Used in the morning greeting.', 'up')}</h2>
        <input class="fld name" id="settings-name" data-el="name" maxlength="40" autocomplete="off" spellcheck="false" placeholder="Optional">
        <label class="wash" for="settings-washroom">Washroom up to</label>
        <span class="wash"><input type="number" class="fld" id="settings-washroom" data-el="washroom" min="10" max="90" step="1" inputmode="numeric"> min ${hint('While you are away on the washroom step, the song stays quiet up to this long. Then it comes back.', 'up')}</span>
      </section>
    </div>
    <div class="col rest">
      <section class="sec">
        <div class="st"><h2>Every week</h2>${hint('Switch a day off and it never rings.')}</div>
        <div class="wks">${Object.entries(DAYS).map(([day, label]) => `<div class="wd" data-day="${day}">
          <span class="d">${label}</span>
          <input class="fld t" data-time="${day}" inputmode="numeric" maxlength="5" autocomplete="off" aria-label="${label} time">
          <input type="checkbox" class="tgl" role="switch" data-on="${day}" aria-label="${label} alarm">
          <span class="n" data-note="${day}"></span>
        </div>`).join('')}</div>
      </section>
      <div class="sec pair">
        <section>
          <div class="st"><h2>Check it works</h2><a class="lnk end" href="#/test?run">${icon('retry')}Run the checks</a></div>
          <div>
            <div class="mstrip" data-el="strip"></div>
            <p class="sum" data-el="sum">Not run yet</p>
          </div>
        </section>
        <section>
          <div class="st"><h2>Thoughts</h2><a class="lnk end" href="#/thoughts">Manage${icon('arrow')}</a></div>
          <p class="line" data-el="thoughts">&nbsp;</p>
        </section>
      </div>
      <section class="sec">
        <h2 class="st">Devices</h2>
        <div class="devs">
          <div class="dv">
            <p class="small">${icon('cam')}Camera<a class="lnk" href="#/camera">${icon('scan')}Set up</a></p>
            <div class="pick" data-el="camera"></div>
          </div>
          <div class="dv">
            <p class="small">${icon('lamp')}Lamp ${hint('A USB relay can switch a lamp on when it rings. Plug one in and pick its port here.', 'up')}</p>
            <div class="pick" data-el="lamp"></div>
          </div>
          <div class="dv">
            <p class="small">${icon('music')}Songs<a class="lnk" href="#/music">Manage${icon('arrow')}</a></p>
            <div class="dval"><span data-el="songs">&nbsp;</span><button type="button" class="lnk play" data-el="play">${icon('play')}<span>Play 3 s</span></button></div>
          </div>
        </div>
        <div class="vol">
          <p class="small">${icon('music')}Alarm volume ${hint("Starts at 40% of this and climbs to it in this many seconds while you're in bed. 0 = full at once.", 'up')}</p>
          <input type="range" class="rng" data-el="volume" min="20" max="100" step="5" aria-label="Alarm volume">
          <output class="dval" data-el="volume-out"></output>
          <label class="rise">Reaches it in <input type="number" class="fld" data-el="rise" min="0" max="300" step="1" inputmode="numeric"> s</label>
        </div>
        <div class="rec">
          <label><input type="checkbox" class="tgl" role="switch" data-el="record">Save camera video and numbers to improve tracking (stays on this laptop, 14 days)</label>
          <button type="button" class="lnk" data-el="rec-delete">Delete all</button>
        </div>
      </section>
      <section class="sec">
        <h2 class="st">Morning extras</h2>
        <div class="xtr">${Object.entries(EXTRAS).map(([key, label]) => `<div class="xr"><label><input type="checkbox" class="tgl" role="switch" data-extra="${key}">${label}</label>${key === 'voice' ? `<button type="button" class="lnk hear" data-el="hear" aria-label="Hear the voice guide">${icon('play')}</button>` : ''}${hint(EXTRA_HINTS[key], 'up end')}</div>`).join('')}</div>
      </section>
    </div>
  </div>
  <footer class="foot">
    <div class="fs clean" data-el="clean"><span class="ck" data-el="ck">${icon('check')}</span><span data-el="saved">All saved</span></div>
    <div class="fs dirty hide" data-el="dirty" inert>
      <p class="n"><span data-el="count"></span><small data-el="what"></small></p>
      <button type="button" class="btn ghost" data-el="discard">Discard</button>
      <button type="submit" class="btn savebtn" data-el="save">Save changes</button>
    </div>
    <div class="fs halt hide" data-el="halt" inert>
      ${icon('halt')}<span>Emergency stop · type</span><b class="lg" data-el="phrase"></b>
      <input class="fld" data-el="stop-phrase" autocomplete="off" spellcheck="false" aria-label="Stop phrase">
      <button type="button" class="btn ghost" data-el="stop">Stop</button>
    </div>
  </footer>
</form>`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Unsaved changes, kept here while another page is shown: the module outlives each mount.
let kept = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function readCountdown() {
  try {
    const saved = Number(localStorage.getItem(COUNTDOWN_KEY));
    return COUNTDOWNS.includes(saved) ? saved : 30;
  } catch {
    return 30;
  }
}

export function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  const form = root.firstElementChild;
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const all = (selector) => [...root.querySelectorAll(selector)];
  const timers = [];
  let saved = null;
  let baseline = null;
  let overrideDate = null;
  let word = 'tomorrow';
  let serverNext = null;
  let session = null;
  let cameras = [];
  let ports = [];
  let picked = { cameraMatch: '', lampPort: null };
  let saving = false;
  let footerNote = null;
  let player = null;
  let voice = null;
  let closeMenus = () => {};
  let painted = false;
  // A server without rehearsals or the early check-in never gains them while this page is open, so it stops asking.
  let entriesAbsent = false;

  // A changed value slides in from below, which says it is new; the first values just appear.
  const rises = () => painted && !reducedMotion.matches;
  const swapText = (node, text, rise) => {
    if (node.textContent === text) return;
    node.textContent = text;
    if (rises()) node.animate([{ transform: `translateY(${rise}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  };
  const show = (node, on) => {
    node.classList.toggle('hide', !on);
    node.inert = !on;
  };

  // ---- the form and its unsaved changes ----

  const timeField = (day) => root.querySelector(`[data-time="${day}"]`);
  const dayOn = (day) => root.querySelector(`[data-on="${day}"]`);
  const extraOn = (key) => root.querySelector(`[data-extra="${key}"]`);
  const mode = () => form.elements.mode.value;
  const editableTimes = () => [...all('.wd .fld.t'), ...(mode() === 'time' ? [el('other')] : []), el('reminder')].filter((f) => !f.disabled);
  const invalid = () => editableTimes().some((field) => parseTime(field.value) === null);
  const timeOf = (field) => parseTime(field.value);

  // A box left empty or half typed keeps its saved value, and one typed past its limits takes the nearest.
  const typedWhole = (name, min, max, savedValue) => {
    const typed = el(name).valueAsNumber;
    return Number.isInteger(typed) ? Math.min(max, Math.max(min, typed)) : savedValue;
  };

  // Unreadable times keep their saved value, so the preview never shows a time nobody chose.
  function collect() {
    const weekdays = {};
    for (const day of Object.keys(DAYS)) weekdays[day] = dayOn(day).checked ? timeOf(timeField(day)) ?? baseline.weekdays[day] ?? DEFAULT_TIME : null;
    const override = mode() === 'usual' ? null : { date: overrideDate, time: mode() === 'skip' ? null : timeOf(el('other')) ?? DEFAULT_TIME };
    const extras = Object.fromEntries(Object.keys(EXTRAS).map((key) => [key, extraOn(key).checked]));
    return { ...baseline, weekdays, override, reminderTime: timeOf(el('reminder')) ?? baseline.reminderTime, cameraMatch: picked.cameraMatch, lampPort: picked.lampPort, name: el('name').value.trim(), extras, plan: el('plan').value.trim(), alarmVolume: el('volume').value / 100, riseSeconds: typedWhole('rise', 0, 300, baseline.riseSeconds), washroomMinutes: typedWhole('washroom', 10, 90, baseline.washroomMinutes), recordCamera: el('record').checked };
  }

  // The controls show `shown`: the saved settings, or unsaved changes kept from before a page change.
  function fill(settings, shown = settings) {
    saved = settings;
    const now = new Date();
    const today = dateKey(now);
    // An override made last night for "tomorrow" is dated today once midnight passes; that one is still the one to edit.
    overrideDate = settings.override?.date === today ? today : dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    word = overrideDate === today ? 'today' : 'tomorrow';
    const current = (values) => (values.override?.date === overrideDate ? values.override : null);
    baseline = { ...settings, override: current(settings) };
    const override = current(shown);
    for (const day of Object.keys(DAYS)) {
      timeField(day).value = shown.weekdays[day] ?? DEFAULT_TIME;
      dayOn(day).checked = shown.weekdays[day] !== null;
    }
    form.elements.mode.value = !override ? 'usual' : override.time === null ? 'skip' : 'time';
    el('other').value = override?.time ?? DEFAULT_TIME;
    el('reminder').value = shown.reminderTime;
    el('name').value = shown.name;
    el('plan').value = shown.plan;
    el('volume').value = Math.round(shown.alarmVolume * 100);
    el('rise').value = shown.riseSeconds;
    el('washroom').value = shown.washroomMinutes;
    el('record').checked = shown.recordCamera;
    for (const key of Object.keys(EXTRAS)) extraOn(key).checked = shown.extras[key];
    picked = { cameraMatch: shown.cameraMatch, lampPort: shown.lampPort };
    el('word').textContent = word === 'today' ? 'Today' : 'Tomorrow';
    el('plan-word').textContent = word === 'today' ? "Today's plan" : "Tomorrow's plan";
    for (const field of all('.fld.t')) field.removeAttribute('aria-invalid');
    render();
  }

  // ---- what the page shows ----

  function renderNext(draft, dirty) {
    const now = new Date();
    const next = dirty ? nextAlarm(draft, now) : serverNext;
    el('hero').classList.toggle('off', !next);
    swapText(el('hero'), next ? hhmm(next) : 'Off', 30);
    const [first, ...rest] = alarmLine(next, draft.override, now);
    const line = el('line');
    if (line.dataset.text !== [first, ...rest].join('|')) {
      line.dataset.text = [first, ...rest].join('|');
      line.innerHTML = '<b></b>';
      line.firstChild.textContent = first;
      line.append(rest.map((part) => ` · ${part}`).join(''));
      if (rises()) line.animate([{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    // With bedtime from wake time on, the reminder follows the ring: it is shown rather than edited, and goes with the ring.
    const bedtime = draft.extras.bedtime;
    const reminder = reminderFor(draft, next);
    const night = tonight(next, reminder, now);
    el('reminder').hidden = bedtime;
    el('reminder').disabled = bedtime;
    el('bedtime').hidden = !bedtime;
    el('reminder-stop').classList.toggle('gone', bedtime && !night);
    for (const name of ['ring', 'recheck', 'sleep']) el(name).classList.toggle('gone', !night);
    if (night) {
      if (bedtime) swapText(el('bedtime'), reminder, 10);
      swapText(el('ring-t'), night.ring, 10);
      swapText(el('recheck-t'), night.recheck, 10);
      el('sleep').textContent = `${night.sleep} sleep`;
    }
    el('skipnote').textContent = `No ring ${word}`;
    el('skipnote').classList.toggle('on', !night);
    // The plan is written here only while Plan when you stand is on.
    el('plan-row').hidden = !draft.extras.plan;
  }

  function renderWeek(draft) {
    const tomorrowDay = BY_WEEKDAY[new Date(`${overrideDate}T00:00`).getDay()];
    for (const day of Object.keys(DAYS)) {
      const on = dayOn(day).checked;
      timeField(day).disabled = !on;
      const column = root.querySelector(`[data-day="${day}"]`);
      column.classList.toggle('off', !on);
      column.classList.toggle('next', day === tomorrowDay);
      const oneOff = day === tomorrowDay && draft.override;
      const note = root.querySelector(`[data-note="${day}"]`);
      note.textContent = oneOff ? (draft.override.time === null ? 'Skipped' : `${draft.override.time} once`) : on ? '' : 'Off';
      note.classList.toggle('y', Boolean(oneOff));
    }
  }

  function renderModes() {
    el('seg').querySelector('.seg-ind').style.transform = `translateX(${MODES.indexOf(mode()) * 100}%)`;
    el('other').classList.toggle('shown', mode() === 'time');
    el('other').disabled = mode() !== 'time';
    const countSeg = el('count-seg');
    countSeg.querySelector('.seg-ind').style.transform = `translateX(${COUNTDOWNS.indexOf(Number(form.elements.count.value)) * 100}%)`;
  }

  function renderFooter(changes) {
    const ringing = isActive(session);
    const dirty = !ringing && (changes.length > 0 || saving);
    show(el('halt'), ringing);
    show(el('dirty'), dirty);
    show(el('clean'), !ringing && !dirty);
    if (dirty && !saving) {
      const bad = invalid();
      el('count').textContent = footerNote ?? (bad ? 'Use a time like 06:30' : `${plural(changes.length, 'unsaved change')}`);
      el('count').classList.toggle('err', Boolean(footerNote) || bad);
      el('what').textContent = footerNote || bad ? '' : changes.join(' · ');
      el('save').disabled = bad;
    }
  }

  function render() {
    if (!baseline) return;
    const draft = collect();
    el('volume-out').textContent = `${el('volume').value}%`;
    const changes = describeChanges(baseline, draft, word);
    renderModes();
    renderWeek(draft);
    renderNext(draft, changes.length > 0);
    renderFooter(changes);
    renderPickers(draft);
    painted = true;
  }

  // ---- devices: camera and lamp pickers ----

  function pickerHtml(items, selected, heading, empty) {
    const current = items.find((item) => item.value === selected);
    const options = items.length
      ? items.map((item) => `<button type="button" class="mi" role="option" data-value="${items.indexOf(item)}" aria-selected="${item === current}">${item === current ? icon('check') : '<span></span>'}<span class="mn"></span>${item.tag ? `<span class="tag">${item.tag}</span>` : '<span></span>'}</button>`).join('')
      : `<p class="mempty">${empty}</p>`;
    return `<button type="button" class="fld sel" aria-haspopup="listbox" aria-expanded="false"><span class="v"></span>${icon('chev')}</button>
      <div class="menu" role="listbox" aria-label="${heading}"><p class="mh">${heading}</p>${options}</div>`;
  }

  function renderPicker(host, { items, selected, label, heading, empty, onPick }) {
    const key = JSON.stringify([items, selected, label]);
    if (host.dataset.key === key) return;
    const open = host.classList.contains('open');
    host.dataset.key = key;
    host.innerHTML = pickerHtml(items, selected, heading, empty);
    host.querySelector('.v').textContent = label;
    host.querySelectorAll('.mi').forEach((option) => {
      const item = items[Number(option.dataset.value)];
      option.querySelector('.mn').textContent = item.name;
      option.addEventListener('click', () => {
        onPick(item.value);
        closePicker(host, true);
      });
    });
    host.querySelector('.sel').addEventListener('click', () => (host.classList.contains('open') ? closePicker(host, true) : openPicker(host)));
    if (open) openPicker(host);
  }

  function openPicker(host) {
    closeMenus();
    host.classList.add('open');
    host.querySelector('.sel').setAttribute('aria-expanded', 'true');
    (host.querySelector('[aria-selected="true"]') ?? host.querySelector('.mi'))?.focus();
  }

  function closePicker(host, refocus) {
    if (!host.classList.contains('open')) return;
    host.classList.remove('open');
    host.querySelector('.sel').setAttribute('aria-expanded', 'false');
    if (refocus) host.querySelector('.sel').focus();
  }

  function moveInMenu(host, event) {
    if (!host.classList.contains('open')) return;
    const options = [...host.querySelectorAll('.mi')];
    const at = options.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePicker(host, true);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const down = event.key === 'ArrowDown';
      const next = at < 0 ? (down ? 0 : options.length - 1) : (at + (down ? 1 : -1) + options.length) % options.length;
      options[next]?.focus();
    } else if (event.key === 'Tab') closePicker(host, false);
  }

  function renderPickers(draft) {
    const named = cameras.some((camera) => camera.label);
    const inUse = pickCamera(cameras, saved.cameraMatch);
    const chosen = named ? pickCamera(cameras, draft.cameraMatch) : null;
    renderPicker(el('camera'), {
      items: named ? cameras.map((camera) => ({ value: camera.label, name: camera.label, tag: camera === inUse ? 'in use' : '' })) : [],
      selected: chosen?.label,
      label: chosen?.label ?? (cameras.length ? draft.cameraMatch || 'Any camera' : 'No camera connected'),
      heading: 'Connected cameras',
      empty: cameras.length ? 'Names show after Camera setup has used the camera once.' : 'No camera connected.',
      onPick: (label) => {
        picked.cameraMatch = label;
        render();
      },
    });
    const lamp = el('lamp');
    const known = ports.length > 0 || draft.lampPort !== null;
    lamp.classList.toggle('bare', !known);
    if (!known) {
      lamp.dataset.key = '';
      lamp.textContent = 'No relay connected';
      return;
    }
    const portItems = [{ value: null, name: 'No lamp' }, ...ports.map((port) => ({ value: port, name: port })), ...(draft.lampPort && !ports.includes(draft.lampPort) ? [{ value: draft.lampPort, name: `${draft.lampPort} · not found` }] : [])];
    renderPicker(lamp, {
      items: portItems,
      selected: draft.lampPort,
      label: draft.lampPort ?? 'No lamp',
      heading: 'Relay port',
      empty: '',
      onPick: (port) => {
        picked.lampPort = port;
        render();
      },
    });
  }

  async function loadCameras() {
    try {
      cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'videoinput');
    } catch {
      cameras = [];
    }
    render();
  }

  // ---- songs ----

  async function loadSongs() {
    try {
      const { data } = await api('GET', '/api/songs');
      el('songs').textContent = data.count ? plural(data.count, 'song') : 'No songs yet';
      el('songs').classList.toggle('empty', !data.count);
      el('play').disabled = !data.count;
    } catch {
      el('songs').textContent = 'Songs unknown';
    }
  }

  function stopPlaying() {
    if (!player) return;
    clearTimeout(player.timer);
    player.audio.pause();
    URL.revokeObjectURL(player.url);
    player = null;
    el('play').innerHTML = `${icon('play')}<span>Play 3 s</span>`;
  }

  // A preview at the speakers' current volume; the sound test in Test tonight plays at alarm volume.
  async function play() {
    if (player) return stopPlaying();
    try {
      const res = await fetch('/api/song');
      if (!res.ok) return ctx.toast('No song to play', { error: true });
      const url = URL.createObjectURL(await res.blob());
      player = { audio: new Audio(url), url, timer: null };
      el('play').innerHTML = `${icon('square')}<span>Stop</span>`;
      await player.audio.play();
      player.timer = setTimeout(stopPlaying, PLAY_MS);
    } catch {
      stopPlaying();
      ctx.toast("Couldn't play a song", { error: true });
    }
  }

  // ---- check it works and after you stand ----

  async function loadChecks() {
    let last = null;
    try {
      const { ok, data } = await api('GET', '/api/checks/last');
      if (ok) last = data;
    } catch {
      return;
    }
    const states = lastStates(last);
    el('strip').innerHTML = states.map((state) => `<i class="${state === 'todo' ? '' : state}"></i>`).join('');
    const sum = el('sum');
    if (!last) return void (sum.textContent = 'Not run yet');
    const { pass, fail, todo } = summarize(states);
    sum.innerHTML = `<b>${pass} pass</b>${fail ? ` · <span class="r">${fail} to fix</span>` : ''}${todo ? ` · ${todo} not run` : ''} · `;
    sum.append(runWhen(new Date(last.at), new Date()));
  }

  async function loadThoughts() {
    try {
      const { ok, data } = await api('GET', '/api/thoughts');
      if (!ok) return;
      const shown = data.filter((thought) => !thought.hidden).length;
      el('thoughts').innerHTML = `<b>${plural(shown, 'thought')}</b><small>one shows for 15 s</small>`;
    } catch {
      // The line stays blank; Manage still opens the page.
    }
  }

  // ---- rehearse, or "I'm up" in the hour before the alarm ----

  // Both are absent on a server without them, and then neither entry shows.
  async function loadEntries() {
    if (entriesAbsent) return;
    let early;
    let rehearse;
    try {
      [early, rehearse] = await Promise.all([api('GET', '/api/alarm/early'), api('GET', '/api/alarm/rehearse')]);
    } catch {
      return;
    }
    entriesAbsent = early.status === 404 && rehearse.status === 404;
    const earlyOn = early.ok && early.data.available;
    el('entry').hidden = !earlyOn && !rehearse.ok;
    el('early').hidden = !earlyOn;
    const reason = rehearse.ok && !rehearse.data.available ? rehearse.data.reason : null;
    // One line at the end of the heading: the early check-in, the rehearsal, or why there can be no rehearsal now.
    el('rehearse').hidden = earlyOn || !rehearse.ok || Boolean(reason);
    el('why').hidden = earlyOn || !reason;
    el('why').textContent = reason ?? '';
    if (reason || earlyOn) closeRehearse();
  }

  function openRehearse() {
    closeMenus();
    el('rsay').classList.remove('err');
    el('rsay').textContent = 'Lie in bed during the count. Then the real ring and routine, and a re-check after 1 min. Nothing is counted.';
    el('rpop').classList.add('on');
    el('rehearse-open').setAttribute('aria-expanded', 'true');
    el('rehearse-start').focus();
  }

  function closeRehearse(refocus = false) {
    if (!el('rpop').classList.contains('on')) return;
    el('rpop').classList.remove('on');
    el('rehearse-open').setAttribute('aria-expanded', 'false');
    if (refocus) el('rehearse-open').focus();
  }

  // The alarm screen takes over the laptop; this window closes with it.
  async function startRehearsal() {
    const countdownSec = Number(form.elements.count.value);
    try {
      localStorage.setItem(COUNTDOWN_KEY, String(countdownSec));
    } catch {
      // Only the remembered choice is lost.
    }
    el('rehearse-start').disabled = true;
    try {
      const { ok, data } = await api('POST', '/api/alarm/rehearse', { countdownSec });
      if (ok) {
        closeRehearse();
        ctx.toast('Rehearsal starting');
      } else {
        el('rsay').classList.add('err');
        el('rsay').textContent = data.error;
      }
    } catch {
      ctx.toast(CLOSED, { error: true });
    }
    el('rehearse-start').disabled = false;
  }

  async function startEarly() {
    el('early').disabled = true;
    try {
      const { ok, data } = await api('POST', '/api/alarm/early', {});
      if (!ok) ctx.toast(data.error, { error: true });
    } catch {
      ctx.toast(CLOSED, { error: true });
    }
    el('early').disabled = false;
    loadEntries();
  }

  // ---- recordings ----

  // Asked twice, since they can't be brought back: the first press only says so, for a few seconds.
  let deleteAskedAt = -Infinity;
  async function deleteRecordings() {
    const button = el('rec-delete');
    if (performance.now() - deleteAskedAt > CONFIRM_MS) {
      deleteAskedAt = performance.now();
      button.textContent = 'Press again';
      timers.push(setTimeout(() => (button.textContent = 'Delete all'), CONFIRM_MS));
      return;
    }
    deleteAskedAt = -Infinity;
    button.textContent = 'Delete all';
    try {
      const { ok, data } = await api('POST', '/api/recordings/delete-all', { confirm: true });
      if (!ok) return ctx.toast("Couldn't delete the recordings", { error: true });
      ctx.toast(data.stopped ? 'Recordings deleted · this alarm records no more' : 'Recordings deleted');
    } catch {
      ctx.toast(CLOSED, { error: true });
    }
  }

  // ---- saving, and the emergency stop while it rings ----

  async function refreshNext() {
    const { data } = await api('GET', '/api/next');
    serverNext = data.at ? new Date(data.at) : null;
  }

  async function save(event) {
    event.preventDefault();
    if (saving || el('dirty').inert || invalid()) return;
    saving = true;
    footerNote = null;
    el('save').disabled = true;
    el('save').innerHTML = '<span class="sv-bar"><i></i></span>Saving…';
    try {
      const [{ ok, status, data }] = await Promise.all([api('PUT', '/api/settings', collect()), wait(reducedMotion.matches ? 0 : SAVE_FILL_MS)]);
      if (ok || status === 500) {
        // A failed task registration still saved the settings, so what is saved is read back.
        const settings = ok ? data : (await api('GET', '/api/settings')).data;
        await refreshNext();
        saving = false;
        fill(settings);
        el('saved').textContent = ok ? `All saved · ${hhmm(new Date())}` : data.error;
        el('clean').classList.toggle('err', !ok);
        el('ck').innerHTML = icon(ok ? 'check' : 'x');
        if (!reducedMotion.matches) el('ck').animate([{ transform: 'scale(0)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .9, .3, 1.3)' });
        if (ok) ctx.toast(serverNext ? `Saved · next alarm ${humanDate(serverNext)}` : 'Saved · no alarm set');
      } else {
        footerNote = data.error;
      }
    } catch {
      footerNote = CLOSED;
    }
    saving = false;
    el('save').innerHTML = 'Save changes';
    render();
  }

  async function stopAlarm() {
    const field = el('stop-phrase');
    try {
      const { ok } = await api('POST', '/api/alarm/stop', { phrase: field.value });
      field.setAttribute('aria-invalid', String(!ok));
      if (!ok) return ctx.toast("That isn't the stop phrase", { error: true });
      field.value = '';
      ctx.toast('Alarm stopped');
      await refresh();
    } catch {
      ctx.toast(CLOSED, { error: true });
    }
  }

  async function refresh() {
    try {
      const [alarm, next] = await Promise.all([api('GET', '/api/alarm'), api('GET', '/api/next')]);
      session = alarm.data;
      serverNext = next.data.at ? new Date(next.data.at) : null;
    } catch {
      return;
    }
    render();
    loadEntries();
  }

  // ---- wiring ----

  form.addEventListener('submit', save);
  form.addEventListener('input', (event) => {
    footerNote = null;
    if (event.target.matches('.fld.t') && parseTime(event.target.value)) event.target.removeAttribute('aria-invalid');
    render();
  });
  form.addEventListener('change', (event) => {
    const field = event.target;
    if (field.matches('.fld.t')) {
      const time = parseTime(field.value);
      if (time) field.value = time;
      field.setAttribute('aria-invalid', String(!field.disabled && !time));
    }
    render();
  });
  el('discard').addEventListener('click', () => {
    footerNote = null;
    fill(saved);
  });
  el('rehearse-open').addEventListener('click', () => (el('rpop').classList.contains('on') ? closeRehearse(true) : openRehearse()));
  el('rehearse-cancel').addEventListener('click', () => closeRehearse(true));
  el('rehearse-start').addEventListener('click', startRehearsal);
  el('rpop').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    closeRehearse(true);
  });
  el('early').addEventListener('click', startEarly);
  el('rec-delete').addEventListener('click', deleteRecordings);
  el('play').addEventListener('click', play);
  // The guide's greeting once, at the laptop's volume as it is now.
  el('hear').addEventListener('click', () => {
    voice ??= createVoice({ alarmVolume: saved?.alarmVolume ?? 1 });
    if (!voice.speaking) voice.say(['up']);
  });
  el('stop').addEventListener('click', stopAlarm);
  // Enter in the stop field stops, rather than saving the form.
  el('stop-phrase').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    stopAlarm();
  });
  for (const host of [el('camera'), el('lamp')]) host.addEventListener('keydown', (event) => moveInMenu(host, event));
  closeMenus = () => {
    for (const host of [el('camera'), el('lamp')]) closePicker(host, false);
    closeRehearse();
  };
  const outside = (event) => {
    if (!event.target.closest('.pick, .rwrap')) closeMenus();
  };
  const onFocus = () => {
    loadSongs();
    loadChecks();
    refresh();
  };
  document.addEventListener('pointerdown', outside);
  addEventListener('focus', onFocus);
  navigator.mediaDevices?.addEventListener('devicechange', loadCameras);
  form.elements.count.value = String(readCountdown());

  (async () => {
    try {
      const [{ data: settings }] = await Promise.all([api('GET', '/api/settings'), refreshNext()]);
      const { draft, stale } = restoreDraft(kept, settings);
      kept = null;
      fill(settings, draft ?? settings);
      if (stale) ctx.toast('Settings changed elsewhere');
      el('phrase').textContent = (await api('GET', '/api/stop-phrase')).data.phrase;
    } catch {
      el('saved').textContent = CLOSED;
      el('clean').classList.add('err');
      el('ck').innerHTML = icon('x');
      return;
    }
    try {
      ports = (await api('GET', '/api/lamp/ports')).data.ports ?? [];
    } catch {
      ports = [];
    }
    await Promise.all([loadCameras(), loadSongs(), loadChecks(), loadThoughts(), refresh()]);
  })();
  timers.push(setInterval(refresh, REFRESH_MS));

  return {
    unmount() {
      if (baseline && !saving) kept = describeChanges(baseline, collect(), word).length ? { saved, draft: collect() } : null;
      for (const timer of timers) clearInterval(timer);
      stopPlaying();
      document.removeEventListener('pointerdown', outside);
      removeEventListener('focus', onFocus);
      navigator.mediaDevices?.removeEventListener('devicechange', loadCameras);
    },
  };
}
