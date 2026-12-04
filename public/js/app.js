// The app window: one tab bar over four pages, plus Music under Settings, all on hash routes. Each page is a module whose
// mount(container, ctx) returns { unmount() }, and unmount stops anything it started (camera, timers, sound). ctx is the
// page's own: { api(path, options) → Promise<Response>, navigate(hash), setCameraState('on'|'off'), toast(text,
// { error }), setFixCount(n), closeWindow() }; api is fetch with the JSON content type, and a plain object body is sent
// as JSON. Once the page is left its ctx goes dead: api rejects and the rest does nothing.
import { api, icon, pageContext, request } from './app-window.js';
import { lastStates } from './check-rows.js';
import { logErrors, pageLog } from './log.js';
import { dateKey } from './logic/next-alarm.js';
import { streaks } from './logic/stats.js';

const PAGES = { settings: 'settings', music: 'music', test: 'test', camera: 'camera-setup', thoughts: 'thoughts', stats: 'stats' };
// A sub-page has no tab of its own, so the tab of the page it belongs to stays current.
const TAB_OF = { music: 'settings' };
const ORDER = Object.keys(PAGES);
const LOADING = { camera: 'Camera setup is loading' };
// The app exits some minutes after its window stops beating.
const UI_BEAT_MS = 10_000;
const TOAST_MS = 2500;
const SLIDE_PX = 28;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const $ = (id) => document.getElementById(id);
const view = $('view');
let current = null;
let navigation = 0;
let toastTimer;

const routeOf = (hash) => {
  const name = hash.replace(/^#\//, '').split('?')[0];
  return Object.hasOwn(PAGES, name) ? name : null;
};

function slide(el, from, to) {
  if (reducedMotion.matches) return Promise.resolve();
  return el.animate([from, to], { duration: 300, easing: 'cubic-bezier(.2, .8, .2, 1)' }).finished.catch(() => {});
}

function placeTabLine(animate) {
  const tab = document.querySelector('.tab[aria-current="page"]');
  const line = $('tab-line');
  line.classList.toggle('still', !animate);
  line.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`;
}

function markTab(name, animate) {
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.route === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  placeTabLine(animate);
}

function setCameraState(state) {
  const on = state === 'on';
  $('cam-state').classList.toggle('on', on);
  $('cam-state').innerHTML = `${icon(on ? 'cam' : 'camoff')}<span><b>Camera ${on ? 'on' : 'off'}</b> · nothing ${on ? '' : 'was '}saved</span>`;
}

function toast(text, { error = false } = {}) {
  const el = $('toast');
  el.querySelector('use').setAttribute('href', error ? '#i-x' : '#i-check');
  el.classList.toggle('err', error);
  el.lastElementChild.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), TOAST_MS);
}

function setFixCount(count) {
  $('fix-count').hidden = !count;
  $('fix-count').innerHTML = `${count}<span class="vh"> to fix</span>`;
}

// Chrome lets a window close itself only while its history holds one entry, so a page change replaces the one before.
const navigate = (hash) => location.replace(hash);

// The page's handle goes dead and the page stops, so a camera or a song it holds stops before the window closes; a page
// that fails to stop must not keep the window open.
function closeWindow() {
  try {
    current?.handle.close();
    current?.page?.unmount();
  } finally {
    window.close();
  }
}

const shell = { api: request, navigate, setCameraState, toast, setFixCount, closeWindow };

function placeholder(name) {
  const page = document.createElement('div');
  page.className = 'loading';
  page.innerHTML = `${icon(name === 'camera' ? 'cam' : 'retry')}<h1></h1>`;
  page.lastElementChild.textContent = LOADING[name] ?? "This page didn't open. Reopen NoSnooze.";
  return page;
}

// After a page change the new page's heading takes the focus, so a keyboard or screen reader user starts there.
function focusHeading(el) {
  const heading = el.querySelector('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

// The new page slides in from the side of its tab and the old one leaves the other way.
async function show(name) {
  if (current?.name === name) return;
  const ticket = ++navigation;
  const leaving = current;
  const direction = leaving && ORDER.indexOf(name) < ORDER.indexOf(leaving.name) ? -1 : 1;
  const el = document.createElement('section');
  el.className = 'page';
  const handle = pageContext(shell);
  current = { name, el, page: null, handle };
  markTab(TAB_OF[name] ?? name, leaving !== null);
  if (leaving) {
    leaving.page?.unmount();
    leaving.handle.close();
    setCameraState('off');
    leaving.el.inert = true;
    slide(leaving.el, { transform: 'none', opacity: 1 }, { transform: `translateX(${-direction * SLIDE_PX}px)`, opacity: 0 }).then(() => leaving.el.remove());
  }
  try {
    const module = await import(`./pages/${PAGES[name]}.js`);
    if (ticket !== navigation) return;
    view.append(el);
    current.page = module.mount(el, handle.ctx);
  } catch {
    if (ticket !== navigation) return;
    el.replaceChildren(placeholder(name));
    view.append(el);
  }
  if (!leaving) return;
  focusHeading(el);
  slide(el, { transform: `translateX(${direction * SLIDE_PX}px)`, opacity: 0 }, { transform: 'none', opacity: 1 });
}

// A page asked for from the tray arrives with the next beat; the tray sends one by bringing the window to the front.
// A session that sent the user to the alarm screen leaves a line on how it ended, shown once. An alarm that needs this
// window's profile asks it to close, and waits longer for a hidden window, whose beats Chrome slows down.
async function beat() {
  try {
    const { data } = await api('POST', '/api/ui/heartbeat', { hidden: document.hidden });
    if (data.close) return closeWindow();
    if (data.route) navigate(`#/${data.route}`);
    if (data.notice) toast(data.notice);
  } catch {
    // The server is gone; the pages say so when they next need it.
  }
}

async function showFixCount() {
  try {
    const { ok, data } = await api('GET', '/api/checks/last');
    if (ok) setFixCount(lastStates(data).filter((state) => state === 'fail').length);
  } catch {
    // Without the last run there is simply no badge.
  }
}

// The Stats tab carries the current streak, and nothing while there is none, so a broken streak never shows as a zero.
async function showStreak() {
  try {
    const { ok, data } = await api('GET', '/api/mornings');
    if (!ok) return;
    const { current } = streaks(data.mornings, dateKey(new Date()));
    $('streak').hidden = current < 1;
    $('streak').querySelector('b').textContent = current;
    placeTabLine(false);
  } catch {
    // Without the mornings there is simply no streak on the tab.
  }
}

// An unknown address lands on Settings, the default page.
function route() {
  if (!routeOf(location.hash)) history.replaceState(null, '', '#/settings');
  show(routeOf(location.hash));
}

logErrors(pageLog('app'));
addEventListener('hashchange', route);
// Links to a page go through navigate too; one opened elsewhere with a modifier key is left alone.
addEventListener('click', (event) => {
  const link = event.target.closest?.('a[href^="#/"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  navigate(link.getAttribute('href'));
});
addEventListener('focus', beat);
addEventListener('focus', showStreak);
route();
beat();
setInterval(beat, UI_BEAT_MS);
showFixCount();
showStreak();
document.fonts.ready.then(() => placeTabLine(false));
// The tabs grow with the window, so the underline follows them.
addEventListener('resize', () => placeTabLine(false));
