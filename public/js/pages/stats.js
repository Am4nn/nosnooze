// Stats: the streak, how long getting up took, every real morning newest first, and the morning selfies as a timelapse.
// Nothing here changes a morning, which the server writes once its re-check is over; only the selfies can be deleted.
import { hint, icon, loadStyles } from '../app-window.js';
import { dayDate, hhmm } from '../clock.js';
import { dateKey } from '../logic/next-alarm.js';
import { framesFor, GOOD_UP_MS, recent, streaks, videoName } from '../logic/stats.js';
import { frameTimes, webm } from '../logic/video.js';

const MIN = 60_000;
const CHART_MORNINGS = 30;
// The chart's height stands for at least this long, so a week of quick mornings doesn't fill it, and at most the longer,
// so one slow morning doesn't flatten the rest.
const CHART_FLOOR_MS = 15 * MIN;
const CHART_CEILING_MS = 30 * MIN;
// Bars this close to the right edge open their tip leftward.
const TIPS_FROM_RIGHT = 8;
// The list shows the last two weeks until asked for all, so what follows it stays near.
const FOLDED_ROWS = 14;
const RECHECKS = { up: 'Up', gaveUp: 'Gave up', stopped: 'Stopped', none: 'None' };
const CLOSED = "NoSnooze isn't running. Open it again from the shortcut.";
const RANGES = [['7 d', 7], ['30 d', 30], ['1 year', 365], ['All', Infinity]];
const SPEEDS = [4, 8, 12];
// Every frame is a whole new photo, which the encoder's default bitrate blurs.
const VIDEO_BITS = 8_000_000;
// The download reads the video after the click returns, so its address has to outlive the click.
const KEEP_URL_MS = 60_000;

const seg = (name, label, choices) =>
  `<div class="seg" role="radiogroup" aria-label="${label}" data-el="${name}"><i class="seg-ind"></i>${choices.map((text, i) => `<label><input type="radio" name="stats-${name}" value="${i}">${text}</label>`).join('')}</div>`;

const TEMPLATE = `<div class="stats">
  <div class="phead">
    <div class="phd"><h1 class="lg" tabindex="-1">Stats</h1></div>
    <p class="psub">Every real morning on this laptop. Rehearsals don't count.</p>
  </div>
  <div class="pbody">
    <div class="sec stop" data-el="top" hidden>
      <section class="skw">
        <div class="st"><h2>Streak</h2>${hint('Good mornings in a row: up within 10 min of the ring, with every task done. A day without an alarm neither counts nor breaks it.')}</div>
        <div data-el="streak"></div>
        <dl class="sfacts">
          <div><dt>Best</dt><dd data-el="best"></dd></div>
          <div><dt>Last 14 days</dt><dd data-el="recent"></dd></div>
        </dl>
      </section>
      <section>
        <h2 class="st"><span>Time to get up <small>· last ${CHART_MORNINGS} mornings</small></span></h2>
        <div class="chart" data-el="chart"></div>
      </section>
    </div>
    <section class="sec">
      <h2 class="st" data-el="list-title">Mornings</h2>
      <div data-el="list"></div>
    </section>
    <section class="sec" data-el="lapse" hidden>
      <div class="st"><h2 data-el="lapse-title">Timelapse</h2>${hint('One photo each morning, from the same spot. They stay on this laptop until you delete them.')}</div>
      <p class="empty" data-el="lapse-empty">No selfies yet. Turn on Morning selfie in Settings.</p>
      <div class="lapse" data-el="lapse-body">
        <div class="ltop">
          <div class="lplay"><canvas data-el="canvas" width="1280" height="960"></canvas></div>
          <div class="lside" data-el="side">
            <fieldset class="lset" data-el="set">
              <div><p class="small">Range</p>${seg('range', 'Range', RANGES.map(([label]) => label))}</div>
              <div><p class="small">Speed</p>${seg('speed', 'Speed', SPEEDS.map((fps) => `${fps} fps`))}</div>
            </fieldset>
            <div class="lbtns"><button type="button" class="btn ghost" data-act="play" data-el="play"></button><button type="button" class="btn ghost" data-act="save" data-el="save"></button></div>
            <p class="lcap" data-el="caption"></p>
          </div>
        </div>
        <ul class="lstrip" data-el="strip" aria-label="Photos in this range"></ul>
        <div class="lact" data-el="act"></div>
      </div>
    </section>
  </div>
</div>`;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sinceRing = (morning, at) => Date.parse(at) - Date.parse(morning.ringAt);
const upMs = (morning) => (morning.upAt ? sinceRing(morning, morning.upAt) : null);
// With the year: a timelapse can run longer than one.
const dateLabel = (date) => `${dayDate(new Date(`${date}T00:00`))} ${date.slice(0, 4)}`;
const photoSrc = (date) => `/api/selfies/${date}.jpg`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mmss(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function streakHtml(current) {
  if (!current) return '<p class="snone">A good morning starts a streak.</p>';
  return `<p class="lg sk">${icon('flame')}<span>${current}</span></p><p class="small">in a row</p>`;
}

// Oldest on the left. A morning nobody was seen standing in keeps its place with a stub, so the gaps stay honest.
function chartHtml(mornings) {
  const shown = mornings.slice(0, CHART_MORNINGS).reverse();
  const bars = shown.map((morning, i) => {
    const up = upMs(morning);
    const tone = up === null ? ' none' : up > GOOD_UP_MS ? ' late' : '';
    const place = i >= shown.length - TIPS_FROM_RIGHT ? 'up end' : 'up';
    const say = `${dayDate(new Date(morning.ringAt))} · ${up === null ? 'not seen standing' : `up after ${mmss(up)}`}`;
    return `<span class="cb${tone}"><i></i><span class="vh">${say}</span><span class="tip ${place}" aria-hidden="true">${say}</span></span>`;
  });
  const ends = (shown.length > 1 ? [shown[0], shown.at(-1)] : shown).map((m) => `<span>${dayDate(new Date(m.ringAt))}</span>`);
  return `<div class="plot"><i class="goal"></i><span class="goal-l">10 min</span><div class="bars">${bars.join('')}</div></div><div class="cx">${ends.join('')}</div>`;
}

// The bar heights are set here rather than in the markup: the CSP allows no inline styles.
function sizeChart(chart, mornings) {
  const ups = mornings.slice(0, CHART_MORNINGS).reverse().map(upMs);
  const top = Math.min(CHART_CEILING_MS, Math.max(CHART_FLOOR_MS, ...ups.filter((up) => up !== null)));
  chart.querySelector('.plot').style.setProperty('--goal', String(GOOD_UP_MS / top));
  chart.querySelectorAll('.cb').forEach((bar, i) => bar.style.setProperty('--h', String(Math.min(1, (ups[i] ?? 0) / top))));
}

// A morning's selfie is the photo of its date; the column is there only once there are photos.
function row(morning, photoDates) {
  const up = upMs(morning);
  const ring = new Date(morning.ringAt);
  const tr = document.createElement('tr');
  tr.innerHTML = `<td class="g">${morning.good ? `${icon('check')}<span class="vh">Good morning</span>` : ''}</td>
    <td class="d">${dayDate(ring)}</td>
    <td>${hhmm(ring)}${morning.kind === 'early' ? '<small> · early</small>' : ''}</td>
    <td${up === null ? ' class="no"' : ''}>${up === null ? 'Not seen' : mmss(up)}</td>
    <td${morning.doneAt ? '' : ' class="no"'}>${morning.doneAt ? mmss(sinceRing(morning, morning.doneAt)) : 'Stopped'}</td>
    <td${morning.recheck === 'none' ? ' class="no"' : ''}>${RECHECKS[morning.recheck]}</td>
    <td class="p"></td>${photoDates.size ? `<td class="s">${photoDates.has(morning.date) ? `<img src="${photoSrc(morning.date)}" alt="Selfie" loading="lazy">` : ''}</td>` : ''}`;
  const plan = tr.querySelector('.p');
  plan.textContent = morning.plan;
  plan.title = morning.plan;
  return tr;
}

function listHtml(count, selfies) {
  return `<table class="mtab">
    <thead><tr><th class="g"><span class="vh">Good morning</span></th><th>Day</th><th>Ring</th><th>Up after</th><th>Done after</th><th>Re-check</th><th>Plan</th>${selfies ? '<th>Selfie</th>' : ''}</tr></thead>
    <tbody></tbody>
  </table>${count > FOLDED_ROWS ? '<button type="button" class="lnk more"></button>' : ''}`;
}

const thumbHtml = (frame, i) =>
  `<li class="lth"><button type="button" class="lshow" data-act="show" data-i="${i}"><img src="${photoSrc(frame.date)}" alt="${dateLabel(frame.date)}" loading="lazy"></button><button type="button" class="ldel" data-act="ask" data-i="${i}">${icon('x')}<span class="vh">Delete the photo of ${dateLabel(frame.date)}</span></button></li>`;

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_URL_MS);
}

export function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.hidden = true;
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const canvas = el('canvas');
  // A saved video copies every frame out of the canvas for its encoder, which a canvas in memory gives at once.
  const paper = canvas.getContext('2d', { willReadFrequently: true });
  const tokens = getComputedStyle(document.documentElement);
  const images = new Map();
  let left = false;
  let mornings = [];
  let photos = [];
  // The date of the photo the selfie spot was set from, or null.
  let reference = null;
  let unfolded = false;
  let range = 1;
  let speed = 1;
  // The photos of the range, oldest first.
  let frames = [];
  // The playing under way, { saving }, or null.
  let run = null;
  // Counts the stills asked for, so one that loads after a later one, or after a stop, is not painted.
  let asked = 0;
  // What the delete row is asking about: a photo's date, 'all', or nothing.
  let confirming = null;

  function renderMornings() {
    el('top').hidden = !mornings.length;
    if (!mornings.length) return void (el('list').innerHTML = '<p class="empty">No mornings yet. Your first one shows here.</p>');
    const today = dateKey(new Date());
    const { current, best } = streaks(mornings, today);
    const lately = recent(mornings, today);
    el('streak').innerHTML = streakHtml(current);
    el('best').textContent = best ? plural(best, 'morning') : 'None yet';
    el('recent').textContent = lately.total ? `${lately.good} of ${plural(lately.total, 'morning')} good` : 'No mornings';
    el('chart').innerHTML = chartHtml(mornings);
    sizeChart(el('chart'), mornings);
    el('list-title').textContent = `Mornings · ${mornings.length}`;
    const photoDates = new Set(photos.map((photo) => photo.date));
    el('list').innerHTML = listHtml(mornings.length, photoDates.size > 0);
    const rows = mornings.map((morning) => row(morning, photoDates));
    el('list').querySelector('tbody').append(...rows);
    const more = el('list').querySelector('.more');
    const fold = () => {
      rows.forEach((tr, i) => (tr.hidden = !unfolded && i >= FOLDED_ROWS));
      if (more) more.textContent = unfolded ? 'Show fewer' : `Show all ${mornings.length}`;
    };
    fold();
    more?.addEventListener('click', () => {
      unfolded = !unfolded;
      fold();
    });
  }

  function image(date) {
    if (!images.has(date)) {
      const img = new Image();
      img.src = photoSrc(date);
      images.set(date, img.decode().then(() => img, () => null));
    }
    return images.get(date);
  }

  // The photo as taken, contained in the canvas, which keeps its size while a video is saved. The date sits on a solid
  // plate in the bottom-right corner, like every label over the camera picture.
  function paint(img, date, i) {
    const { width, height } = canvas;
    const fit = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    const [w, h] = [img.naturalWidth * fit, img.naturalHeight * fit];
    paper.fillStyle = tokens.getPropertyValue('--camera-ground');
    paper.fillRect(0, 0, width, height);
    paper.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    const label = dateLabel(date);
    const em = height / 24;
    paper.font = `750 ${em}px "Sofia Sans", sans-serif`;
    const [plateW, plateH] = [paper.measureText(label).width + 1.2 * em, 1.8 * em];
    const [x, y] = [width - 0.8 * em - plateW, height - 0.8 * em - plateH];
    paper.fillStyle = tokens.getPropertyValue('--ground');
    paper.fillRect(x, y, plateW, plateH);
    paper.fillStyle = tokens.getPropertyValue('--chalk');
    paper.textBaseline = 'middle';
    paper.fillText(label, x + 0.6 * em, y + plateH / 2);
    el('strip').querySelector('.on')?.classList.remove('on');
    el('strip').children[i]?.classList.add('on');
  }

  async function still(i) {
    const ticket = ++asked;
    const { date } = frames[i];
    const img = await image(date);
    if (ticket !== asked || run || !img) return;
    Object.assign(canvas, { width: img.naturalWidth, height: img.naturalHeight });
    paint(img, date, i);
  }

  function showRun() {
    el('play').innerHTML = run ? `${icon('square')}Stop` : `${icon('play')}Play`;
    el('play').disabled = frames.length < 2;
    el('save').textContent = run?.saving ? 'Saving…' : 'Save video';
    el('save').disabled = Boolean(run?.saving) || frames.length < 2;
    el('set').disabled = Boolean(run?.saving);
  }

  function stop() {
    run = null;
    asked++;
    showRun();
  }

  // The range once from its first photo, at the speed chosen, which can change as it plays. A stop, or a change to the
  // photos, ends it.
  async function play() {
    const mine = { saving: false };
    run = mine;
    showRun();
    const list = frames;
    try {
      for (const [i, { date }] of list.entries()) {
        const due = performance.now() + 1000 / SPEEDS[speed];
        const img = await image(date);
        // One photo loads ahead, so the next is ready on time without the whole range loading at once.
        if (i + 1 < list.length) image(list[i + 1].date);
        if (run !== mine) return;
        if (img) paint(img, date, i);
        await wait(due - performance.now());
        if (run !== mine) return;
      }
    } finally {
      if (run === mine) stop();
    }
  }

  // Each photo is drawn, copied out as a frame stamped with its own time, and encoded before the next is drawn, so the
  // video has every photo for exactly its frame time however busy the laptop is; a busy laptop only takes longer to save.
  // It runs as fast as the encoder does, not in real time.
  async function saveVideo() {
    const mine = { saving: true };
    run = mine;
    showRun();
    const list = frames;
    const fps = SPEEDS[speed];
    const times = frameTimes(list.length, fps);
    const { width, height } = canvas;
    const encoded = [];
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        encoded.push({ data, start: chunk.timestamp / 1000 });
      },
      // A failure also rejects the flush that waits on it, which is where it is caught.
      error: () => {},
    });
    try {
      encoder.configure({ codec: 'vp8', width, height, bitrate: VIDEO_BITS, framerate: fps });
      for (const [i, { date }] of list.entries()) {
        const img = await image(date);
        if (i + 1 < list.length) image(list[i + 1].date);
        if (run !== mine) return;
        // A photo that won't load leaves the one before it on the canvas for its time.
        if (img) paint(img, date, i);
        const frame = new VideoFrame(canvas, { timestamp: times[i] * 1000 });
        encoder.encode(frame, { keyFrame: true });
        frame.close();
        await encoder.flush();
      }
      download(new Blob([webm({ width, height, frames: encoded, end: times.at(-1) })], { type: 'video/webm' }), videoName(list));
      ctx.toast('Video saved to Downloads');
    } catch {
      ctx.toast("The video didn't save.", { error: true });
    } finally {
      if (encoder.state !== 'closed') encoder.close();
      if (run === mine) stop();
    }
  }

  function renderAct() {
    if (!confirming) return void (el('act').innerHTML = '<button type="button" class="lnk" data-act="ask">Delete all photos</button>');
    const all = confirming === 'all';
    const spot = confirming === reference ? '<small>This is your selfie spot. Deleting it means setting a new spot next time.</small>' : '';
    el('act').innerHTML = `<p>${all ? `Delete all ${plural(photos.length, 'photo')}? They can't be brought back.` : `Delete the photo of ${dateLabel(confirming)}?`}${spot}</p>
      <button type="button" class="btn chalk" data-act="delete">${all ? 'Delete all' : 'Delete'}</button><button type="button" class="btn ghost" data-act="keep">Keep</button>`;
    el('act').querySelector('[data-act="keep"]').focus();
  }

  // The strip scrolled to the newest photos, the one shown among them. It has no width while the page is still hidden.
  const showNewest = () => (el('strip').scrollLeft = el('strip').scrollWidth);

  // Shown oldest first, with the range's newest photo still. One photo is just a still, with nothing to play.
  function renderLapse() {
    frames = framesFor(photos, RANGES[range][1]);
    confirming = null;
    el('lapse').hidden = false;
    el('lapse-title').textContent = photos.length ? `Timelapse · ${plural(photos.length, 'photo')}` : 'Timelapse';
    el('lapse-empty').hidden = photos.length > 0;
    el('lapse-body').hidden = !photos.length;
    if (!photos.length) return;
    el('side').hidden = photos.length < 2;
    const [first, last] = [frames[0].date, frames.at(-1).date];
    el('caption').textContent = `${plural(frames.length, 'photo')} · ${dateLabel(first)}${first === last ? '' : ` to ${dateLabel(last)}`}`;
    el('strip').innerHTML = frames.map(thumbHtml).join('');
    showNewest();
    renderAct();
    showRun();
    still(frames.length - 1);
  }

  function setSelfies(answer) {
    stop();
    ({ photos, reference } = answer);
    images.clear();
    renderMornings();
    renderLapse();
  }

  async function refresh() {
    const res = await ctx.api('/api/selfies').catch(() => null);
    if (!left && res?.ok) setSelfies(await res.json());
  }

  async function deletePhotos() {
    const which = confirming;
    stop();
    confirming = null;
    renderAct();
    const request = which === 'all' ? ['/api/selfies/delete-all', { method: 'POST', body: { confirm: true } }] : [`/api/selfies/${which}`, { method: 'DELETE' }];
    const res = await ctx.api(...request).catch(() => null);
    if (left) return;
    if (res?.ok) ctx.toast(which === 'all' ? 'All photos deleted' : 'Photo deleted');
    else ctx.toast(res ? 'Not deleted. Try again.' : CLOSED, { error: true });
    await refresh();
  }

  function setSeg(name, index) {
    el(name).querySelector(`input[value="${index}"]`).checked = true;
    el(name).querySelector('.seg-ind').style.transform = `translateX(${index * 100}%)`;
  }

  const actions = {
    play: () => (run ? stop() : play()),
    save: () => {
      stop();
      saveVideo();
    },
    show: (button) => {
      stop();
      still(Number(button.dataset.i));
    },
    // A photo asked about is shown, so it is clear which one goes.
    ask: (button) => {
      stop();
      const { i } = button.dataset;
      if (i) still(Number(i));
      confirming = i ? frames[i].date : 'all';
      renderAct();
    },
    keep: () => {
      const was = confirming;
      confirming = null;
      renderAct();
      const index = frames.findIndex((frame) => frame.date === was);
      (index < 0 ? el('act').firstElementChild : el('strip').querySelector(`.ldel[data-i="${index}"]`)).focus();
    },
    delete: deletePhotos,
  };

  el('lapse').addEventListener('click', (event) => {
    const button = event.target.closest('[data-act]');
    if (button) actions[button.dataset.act](button);
  });
  el('lapse').addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && confirming) actions.keep();
  });
  el('range').addEventListener('change', (event) => {
    range = Number(event.target.value);
    setSeg('range', range);
    stop();
    renderLapse();
  });
  el('speed').addEventListener('change', (event) => {
    speed = Number(event.target.value);
    setSeg('speed', speed);
  });
  setSeg('range', range);
  setSeg('speed', speed);

  async function load() {
    try {
      const [answer, selfies] = await Promise.all(
        ['/api/mornings', '/api/selfies'].map(async (path) => {
          const res = await ctx.api(path);
          if (!res.ok) throw new Error(`${path} ${res.status}`);
          return res.json();
        }),
      );
      mornings = answer.mornings;
      setSelfies(selfies);
    } catch {
      if (!left) el('list').innerHTML = `<p class="empty err">Couldn't load the mornings. ${CLOSED}</p>`;
    }
  }

  // Shown once styled; the shell's focus on the heading could not land while it was hidden.
  Promise.all([loadStyles('/stats.css'), load()]).then(() => {
    if (left) return;
    root.hidden = false;
    showNewest();
    if (document.activeElement === document.body) root.querySelector('h1').focus({ preventScroll: true });
  });

  return {
    unmount() {
      left = true;
      stop();
    },
  };
}
