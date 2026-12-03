// Stats: the streak, how long getting up took, and every real morning, newest first. Nothing here changes anything; the
// server writes a morning once its re-check is over.
import { hint, icon, loadStyles } from '../app-window.js';
import { dayDate, hhmm } from '../clock.js';
import { dateKey } from '../logic/next-alarm.js';
import { GOOD_UP_MS, recent, streaks } from '../logic/stats.js';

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
  </div>
</div>`;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sinceRing = (morning, at) => Date.parse(at) - Date.parse(morning.ringAt);
const upMs = (morning) => (morning.upAt ? sinceRing(morning, morning.upAt) : null);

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

function row(morning) {
  const up = upMs(morning);
  const ring = new Date(morning.ringAt);
  const tr = document.createElement('tr');
  tr.innerHTML = `<td class="g">${morning.good ? `${icon('check')}<span class="vh">Good morning</span>` : ''}</td>
    <td class="d">${dayDate(ring)}</td>
    <td>${hhmm(ring)}${morning.kind === 'early' ? '<small> · early</small>' : ''}</td>
    <td${up === null ? ' class="no"' : ''}>${up === null ? 'Not seen' : mmss(up)}</td>
    <td${morning.doneAt ? '' : ' class="no"'}>${morning.doneAt ? mmss(sinceRing(morning, morning.doneAt)) : 'Stopped'}</td>
    <td${morning.recheck === 'none' ? ' class="no"' : ''}>${RECHECKS[morning.recheck]}</td>
    <td class="p"></td>`;
  const plan = tr.querySelector('.p');
  plan.textContent = morning.plan;
  plan.title = morning.plan;
  return tr;
}

function listHtml(count) {
  return `<table class="mtab">
    <thead><tr><th class="g"><span class="vh">Good morning</span></th><th>Day</th><th>Ring</th><th>Up after</th><th>Done after</th><th>Re-check</th><th>Plan</th></tr></thead>
    <tbody></tbody>
  </table>${count > FOLDED_ROWS ? `<button type="button" class="lnk more">Show all ${count}</button>` : ''}`;
}

export function mount(root, ctx) {
  root.innerHTML = TEMPLATE;
  root.hidden = true;
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  let left = false;

  function render(mornings) {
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
    el('list').innerHTML = listHtml(mornings.length);
    const rows = mornings.map(row);
    el('list').querySelector('tbody').append(...rows);
    const fold = (all) => rows.forEach((tr, i) => (tr.hidden = !all && i >= FOLDED_ROWS));
    fold(false);
    el('list').querySelector('.more')?.addEventListener('click', (event) => {
      const all = rows.at(-1).hidden;
      fold(all);
      event.currentTarget.textContent = all ? 'Show fewer' : `Show all ${mornings.length}`;
    });
  }

  async function load() {
    try {
      const res = await ctx.api('/api/mornings');
      if (!res.ok) throw new Error(`mornings ${res.status}`);
      render((await res.json()).mornings);
    } catch {
      if (!left) el('list').innerHTML = `<p class="empty err">Couldn't load the mornings. ${CLOSED}</p>`;
    }
  }

  // Shown once styled; the shell's focus on the heading could not land while it was hidden.
  Promise.all([loadStyles('/stats.css'), load()]).then(() => {
    if (left) return;
    root.hidden = false;
    if (document.activeElement === document.body) root.querySelector('h1').focus({ preventScroll: true });
  });

  return {
    unmount() {
      left = true;
    },
  };
}
