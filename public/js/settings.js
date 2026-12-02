import { api, icon } from './app-window.js';
import { hhmm, parseTime, tonightMarks } from './clock.js';
import { CHECKS, summarize } from './check-rows.js';
import { isActive } from './logic/active.js';

const DAY_LABELS = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const DAYS = Object.keys(DAY_LABELS);
const BY_WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DEFAULT_TIME = '06:30';
const MAX_THOUGHT = 220;
const REFRESH_MS = 15_000;
const TIME_ERROR = 'Use a time like 23:30';
const APP_CLOSED = 'App closed. Reopen Settings.';

const $ = (id) => document.getElementById(id);
const form = $('form');
let loaded;
let nextAt = null;
let thoughts = [];
let statusText = '';

const pad = (n) => String(n).padStart(2, '0');
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function dateKeyInDays(days) {
  const now = new Date();
  return dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

// An override set last night for "tomorrow" is dated today once midnight passes; keep editing that one.
let overrideDate;

function buildWeekdayRows() {
  for (const [day, label] of Object.entries(DAY_LABELS)) {
    const row = document.createElement('div');
    row.className = 'wk';
    row.innerHTML = `<label class="d" for="time-${day}" id="day-${day}">${label}</label>
      <input class="fld t" id="time-${day}" inputmode="numeric" maxlength="5" autocomplete="off">
      <span class="note" id="note-${day}"></span>
      <input type="checkbox" class="tgl" role="switch" id="on-${day}" aria-label="${label} alarm">`;
    $('weekdays').append(row);
  }
}

const timeFields = () => [...form.querySelectorAll('.fld.t')];
const overrideMode = () => form.querySelector('[name=override-mode]:checked').value;
// An off day keeps its time on screen, but only enabled fields are saved, so only they must be valid.
const invalidTimes = () => timeFields().filter((field) => !field.disabled && parseTime(field.value) === null);

function markTime(field) {
  const time = parseTime(field.value);
  if (time) field.value = time;
  field.setAttribute('aria-invalid', String(!field.disabled && !time));
}

function setStatus(kind, text = '') {
  statusText = text;
  const status = $('status');
  status.className = `save ${kind}`;
  status.innerHTML = { saving: '<span class="sv-bar"><i></i></span>', ok: icon('check'), err: icon('x') }[kind] ?? '';
  status.append(text);
}

function renderNotes() {
  const overrideDay = BY_WEEKDAY[new Date(`${overrideDate}T00:00`).getDay()];
  const mode = overrideMode();
  for (const day of DAYS) {
    const marked = day === overrideDay && mode !== 'normal';
    const note = $(`note-${day}`);
    note.textContent = marked ? `${$('override-word').textContent} ${mode === 'skip' ? 'skipped' : $('override-time').value}` : $(`on-${day}`).checked ? '' : 'Off';
    note.classList.toggle('y', marked);
    $(`day-${day}`).classList.toggle('y', marked);
  }
}

function syncControls() {
  if (!loaded) return;
  for (const day of DAYS) $(`time-${day}`).disabled = !$(`on-${day}`).checked;
  $('override-time').disabled = overrideMode() !== 'time';
  for (const field of timeFields()) if (field.disabled) field.removeAttribute('aria-invalid');
  renderNotes();
  const showsError = timeFields().some((field) => field.getAttribute('aria-invalid') === 'true');
  if (showsError) setStatus('err', TIME_ERROR);
  else if (statusText === TIME_ERROR) setStatus('');
  $('save-btn').disabled = invalidTimes().length > 0 || JSON.stringify(collect()) === JSON.stringify(loaded);
}

function fill(settings) {
  for (const day of DAYS) {
    const time = settings.weekdays[day];
    $(`time-${day}`).value = time ?? DEFAULT_TIME;
    $(`on-${day}`).checked = time !== null;
  }
  const existing = settings.override;
  const forToday = existing?.date === dateKeyInDays(0);
  overrideDate = forToday ? existing.date : dateKeyInDays(1);
  $('override-word').textContent = forToday ? 'Today' : 'Tomorrow';
  const override = existing?.date === overrideDate ? existing : null;
  const mode = !override ? 'normal' : override.time === null ? 'skip' : 'time';
  form.querySelector(`[name=override-mode][value=${mode}]`).checked = true;
  $('override-time').value = override?.time ?? DEFAULT_TIME;
  $('reminder-time').value = settings.reminderTime;
  $('camera-match').value = settings.cameraMatch;
  $('lamp-port').value = settings.lampPort ?? '';
  $('user-name').value = settings.name ?? '';
  syncControls();
}

const readTime = (id) => parseTime($(id).value) ?? $(id).value;

function collect() {
  const weekdays = {};
  for (const day of DAYS) weekdays[day] = $(`on-${day}`).checked ? readTime(`time-${day}`) : null;
  const mode = overrideMode();
  const override = mode === 'normal' ? null : { date: overrideDate, time: mode === 'skip' ? null : readTime('override-time') };
  return { ...loaded, weekdays, override, reminderTime: readTime('reminder-time'), cameraMatch: $('camera-match').value.trim(), lampPort: $('lamp-port').value.trim() || null, name: $('user-name').value.trim() };
}

function describeRelative(ms) {
  const minutes = Math.round(ms / 60000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return `in ${Math.floor(hours / 24)} days`;
  return hours ? `in ${hours} h ${minutes % 60} min` : `in ${minutes} min`;
}

function renderTime() {
  const now = new Date();
  $('next-alarm').textContent = nextAt ? hhmm(nextAt) : '--:--';
  $('next-alarm').classList.toggle('none', !nextAt);
  if (nextAt) {
    const day = nextAt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const overridden = loaded.override?.time && loaded.override.date === dateKey(nextAt);
    const only = overridden && `${dateKey(nextAt) === dateKeyInDays(0) ? 'today' : 'tomorrow'} only`;
    $('next-detail').textContent = [day, only, describeRelative(nextAt - now)].filter(Boolean).join(' · ');
  } else $('next-detail').textContent = 'No alarm in the next 7 days';

  const marks = tonightMarks(now, nextAt, loaded.reminderTime);
  const tonight = $('tonight');
  if (!marks.length) return void (tonight.innerHTML = '<p class="empty">No alarm set</p>');
  tonight.innerHTML = `<i class="ln"></i>${marks.map((m) => `<span class="tn ${m.kind}"><b>${m.name}</b><span>${m.time}</span></span>`).join('')}`;
  tonight.querySelectorAll('.tn').forEach((node, i) => (node.style.left = `${(i / (marks.length - 1)) * 100}%`));
}

async function showNext() {
  const { data } = await api('GET', '/api/next');
  nextAt = data.at ? new Date(data.at) : null;
  renderTime();
}

async function showLastRun() {
  const { ok, data } = await api('GET', '/api/checks/last');
  const states = ok && data ? data.results.map((r) => r.state) : CHECKS.map(() => 'todo');
  $('last-strip').innerHTML = states.map((state) => `<i class="${state}"></i>`).join('');
  if (!ok) return void ($('last-run').textContent = "Couldn't read the last run");
  if (!data) return;
  const at = new Date(data.at);
  const when = dateKey(at) === dateKeyInDays(0) ? hhmm(at) : `${at.toLocaleDateString('en-GB', { weekday: 'short' })} ${hhmm(at)}`;
  const { fail, todo } = summarize(states);
  const verdict = fail ? `<span class="bad">${fail} to fix</span>` : todo ? `${todo} not run` : 'all pass';
  $('last-run').innerHTML = `Last run ${when} · ${verdict}`;
}

function showThoughtMessage(text) {
  const message = $('thought-msg');
  message.innerHTML = text ? icon('x') : '';
  message.append(text);
}

const tidy = (text) => text.replace(/\s+/g, ' ').trim();

function syncThoughtField() {
  const length = tidy($('thought-text').value).length;
  const over = length > MAX_THOUGHT;
  $('thought-counter').textContent = `${length} / ${MAX_THOUGHT}`;
  $('thought-counter').classList.toggle('over', over);
  $('thought-text').setAttribute('aria-invalid', String(over));
  $('thought-add').disabled = !length || over;
  showThoughtMessage(over ? `Keep it under ${MAX_THOUGHT} characters so it fits the screen.` : '');
}

function thoughtRow(thought) {
  const row = document.createElement('div');
  row.className = 'thl';
  const text = document.createElement('span');
  text.className = 'q';
  text.textContent = thought.text;
  text.title = thought.text;
  const source = document.createElement('span');
  source.className = thought.own ? 's mine' : 's';
  source.textContent = thought.own ? 'Yours' : thought.author;
  source.title = [thought.author, thought.work].filter(Boolean).join(' · ');
  row.append(text, source);
  if (thought.own) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'rm';
    remove.innerHTML = icon('x');
    remove.setAttribute('aria-label', `Remove "${thought.text}"`);
    remove.addEventListener('click', () => removeThought(thought.id, remove));
    row.append(remove);
  }
  return row;
}

function renderThoughts() {
  $('thought-count').textContent = thoughts.length;
  const list = $('thought-list');
  if (thoughts.length) list.replaceChildren(...thoughts.map(thoughtRow));
  else list.innerHTML = '<p class="empty">No lines yet. Add one above.</p>';
}

async function loadThoughts() {
  try {
    const { ok, data } = await api('GET', '/api/thoughts');
    if (!ok) throw new Error(data.error);
    thoughts = data;
    renderThoughts();
  } catch {
    $('thought-list').innerHTML = '<p class="empty err">Could not load the thoughts. Reopen Settings.</p>';
  }
}

async function addThought() {
  if ($('thought-add').disabled) return;
  $('thought-add').disabled = true;
  try {
    const { ok, data } = await api('POST', '/api/thoughts', { text: $('thought-text').value });
    if (ok) {
      $('thought-text').value = '';
      thoughts = [data, ...thoughts];
      renderThoughts();
      $('thought-list').scrollTop = 0;
    }
    syncThoughtField();
    if (!ok) showThoughtMessage(data.error);
  } catch {
    syncThoughtField();
    showThoughtMessage(APP_CLOSED);
  }
}

async function removeThought(id, button) {
  button.disabled = true;
  try {
    const { ok, data } = await api('DELETE', `/api/thoughts/${encodeURIComponent(id)}`);
    if (!ok) {
      button.disabled = false;
      return showThoughtMessage(data.error);
    }
    thoughts = thoughts.filter((t) => t.id !== id);
    renderThoughts();
  } catch {
    button.disabled = false;
    showThoughtMessage(APP_CLOSED);
  }
}

// These windows open in the alarm's Chrome profile, where the camera grant has to be stored, not in this one.
async function openWindow(page, name) {
  try {
    const { ok, data } = await api('POST', '/api/open', { page });
    setStatus(ok ? 'ok' : 'err', ok ? `Opened ${name}` : `Couldn't open ${name}: ${data.error}`);
  } catch {
    setStatus('err', APP_CLOSED);
  }
}

async function showStopPhrase() {
  const { data } = await api('GET', '/api/stop-phrase');
  $('stop-text').textContent = `Type “${data.phrase}”`;
}

// A passed morning still waiting for its re-check can be stopped too.
async function syncStop() {
  const { data } = await api('GET', '/api/alarm');
  $('stop-idle').hidden = isActive(data);
  $('stop-live').hidden = !isActive(data);
}

async function stopAlarm() {
  const phrase = $('stop-phrase');
  try {
    const { ok } = await api('POST', '/api/alarm/stop', { phrase: phrase.value });
    phrase.setAttribute('aria-invalid', String(!ok));
    if (!ok) return setStatus('err', "That isn't the stop phrase");
    phrase.value = '';
    setStatus('ok', 'Alarm stopped');
    await syncStop();
  } catch {
    setStatus('err', APP_CLOSED);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  for (const field of timeFields()) markTime(field);
  if (invalidTimes().length) return syncControls();
  setStatus('saving', 'Saving…');
  $('save-btn').disabled = true;
  try {
    const { ok, data } = await api('PUT', '/api/settings', collect());
    // A failed task registration still saved the settings, so what is saved is read back.
    loaded = ok ? data : (await api('GET', '/api/settings')).data;
    setStatus(ok ? 'ok' : 'err', ok ? `Saved ${hhmm(new Date())}` : data.error);
    await showNext();
  } catch {
    setStatus('err', APP_CLOSED);
  }
  syncControls();
});

form.addEventListener('input', (event) => {
  const field = event.target;
  if (field.matches('.fld.t') && field.getAttribute('aria-invalid') === 'true' && parseTime(field.value)) field.removeAttribute('aria-invalid');
  syncControls();
});
form.addEventListener('change', (event) => {
  if (event.target.matches('.fld.t')) markTime(event.target);
  syncControls();
});
$('thought-text').addEventListener('input', syncThoughtField);
$('thought-add').addEventListener('click', addThought);
$('stop-btn').addEventListener('click', stopAlarm);
$('open-test').addEventListener('click', () => openWindow('test', 'Test tonight'));
$('open-camera').addEventListener('click', () => openWindow('camera', 'Camera setup'));
// Enter in these fields acts on them instead of saving the whole form.
$('thought-text').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  addThought();
});
$('stop-phrase').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  stopAlarm();
});

buildWeekdayRows();
syncThoughtField();
loadThoughts();
try {
  loaded = (await api('GET', '/api/settings')).data;
  fill(loaded);
  await Promise.all([showNext(), showLastRun(), syncStop(), showStopPhrase()]);
} catch {
  setStatus('err', APP_CLOSED);
}
setInterval(() => Promise.all([showNext(), syncStop()]).catch(() => {}), REFRESH_MS);
