// Music: how the songs play on the left (order, where the next alarm starts, where the last one stopped), what plays
// next and every song in the folder on the right. Each change is saved at once, and the server answers with the whole
// page, so what it shows is always what the next alarm will play.
import { icon, loadStyles } from '../app-window.js';
import { moveTo, songTime, songTitle } from '../logic/playlist.js';

const CLOSED = "NoSnooze isn't running. Open it again from the shortcut.";
const CHANGED = 'The songs changed · here they are now';
const MODES = ['order', 'shuffle', 'pinned'];
const STARTS = ['continue', 'top', 'pick'];
const MODE_NOTES = {
  order: 'Top to bottom, as in the list. Drag to change it.',
  shuffle: 'A new order every time round.',
  pinned: 'Pinned songs first, in list order, then the rest shuffled.',
};
const ICONS = {
  back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  pin: '<path d="M8.5 3.5h7l-1 6.5 3 3.5h-11l3-3.5z"/><path d="M12 13.5V21"/>',
  next: '<path d="M4 6.5h9M4 12h6M4 17.5h6"/><path d="M17 20V8M13.5 11.5L17 8l3.5 3.5"/>',
  skip: '<path d="M6 6l8 6-8 6z"/><path d="M18 6v12"/>',
};
const own = (name) => `<svg class="i" aria-hidden="true"><use href="#mu-${name}"/></svg>`;
const SPRITE = `<svg class="sprite" aria-hidden="true"><defs>${Object.entries(ICONS).map(([id, d]) => `<symbol id="mu-${id}" viewBox="0 0 24 24">${d}</symbol>`).join('')}</defs></svg>`;
const seg = (name, label, options) => `<div class="seg" role="radiogroup" aria-label="${label}" data-el="${name}"><i class="seg-ind"></i>${options.map(([value, text]) => `<label><input type="radio" name="${name}" value="${value}">${text}</label>`).join('')}</div>`;

const TEMPLATE = `${SPRITE}<div class="music">
  <header class="mhead">
    <a class="lnk" href="#/settings">${own('back')}Settings</a>
    <div class="phd"><h1 class="lg" tabindex="-1">Music</h1><button type="button" class="btn" data-el="folder">${icon('folder')}Open folder</button></div>
  </header>
  <div class="mcols">
    <section class="mhow" aria-label="How the songs play">
      <div class="sec">
        <p class="st">Play order</p>
        <div>
          ${seg('mode', 'Play order', [['order', 'My order'], ['shuffle', 'Shuffle'], ['pinned', 'Mine first']])}
          <p class="mnote" data-el="mode-note"></p>
        </div>
      </div>
      <div class="sec">
        <p class="st">Next alarm starts</p>
        <div>
          ${seg('start', 'Next alarm starts', [['continue', 'Continue'], ['top', 'From the top'], ['pick', 'Pick one']])}
          <div class="mpick">
            <p class="mnote" data-el="start-note"></p>
            <select class="fld" data-el="pick" aria-label="Song for the next alarm" aria-describedby="mu-once" hidden></select>
            <span class="mnote" id="mu-once" data-el="once" hidden>Next alarm only</span>
          </div>
        </div>
      </div>
      <div class="sec">
        <p class="st">Last time</p>
        <p class="mlast" data-el="last"></p>
      </div>
    </section>
    <section class="mlists" data-el="lists">
      <div class="sec mup">
        <p class="st">Up next</p>
        <ol class="mlist" data-el="up" data-list="up" aria-label="Up next"></ol>
      </div>
      <div class="sec mall">
        <p class="st"><span>All songs · <b data-el="count"></b></span></p>
        <ol class="mlist" data-el="all" data-list="all" aria-label="All songs"></ol>
      </div>
      <p class="mempty" data-el="note" hidden></p>
    </section>
  </div>
  <p class="vh" id="mu-move">Drag, or use the arrow keys, to move it.</p>
  <p class="vh" role="status" data-el="say"></p>
</div>`;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Each length is read from the file's own header, one file at a time, and the download stops there. null means the
// browser could not read it, so that song won't play at the alarm either.
function readLength(name) {
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (value) => {
      audio.removeAttribute('src');
      audio.load();
      resolve(value);
    };
    audio.preload = 'metadata';
    audio.addEventListener('loadedmetadata', () => done(Number.isFinite(audio.duration) ? audio.duration : null), { once: true });
    audio.addEventListener('error', () => done(null), { once: true });
    audio.src = `/api/song/${encodeURIComponent(name)}`;
  });
}

export function mount(container, ctx) {
  container.innerHTML = TEMPLATE;
  const root = container.querySelector('.music');
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const lengths = new Map();
  let view = null;
  let picking = false;
  let preview = null;
  let drag = null;
  let left = false;
  let reading = false;
  root.hidden = true;

  const say = (text) => (el('say').textContent = text);
  const draggableNames = (list) => (list === 'all' ? view.settings.order : view.upNext.slice(view.settings.nextOnce ? 1 : 0));

  function setSeg(name, value, values) {
    const group = el(name);
    group.querySelector(`input[value="${value}"]`).checked = true;
    group.querySelector('.seg-ind').style.transform = `translateX(${values.indexOf(value) * 100}%)`;
  }

  function lengthText(name) {
    const seconds = lengths.get(name);
    return seconds === undefined ? '' : seconds === null ? "Won't play" : songTime(seconds);
  }

  function row(name, list, index) {
    const picked = list === 'up' && index === 0 && view.settings.nextOnce === name;
    const movable = list === 'all' || !picked;
    const pins = list === 'all' && view.settings.mode === 'pinned';
    const pinned = view.settings.pinned.includes(name);
    const title = songTitle(name);
    const li = document.createElement('li');
    li.className = 'mrow';
    li.dataset.name = name;
    const acts = list === 'up'
      ? `<span class="macts">${index === 0 ? '' : `<button type="button" class="lnk" data-act="next">${own('next')}Play next</button>`}<button type="button" class="lnk" data-act="skip">${own('skip')}Skip</button></span>`
      : '';
    li.innerHTML = `<button type="button" class="mplay" data-act="play"><span class="mn">${index + 1}</span><svg class="i ip"><use href="#i-play"/></svg><svg class="i is"><use href="#i-square"/></svg></button>
      <span class="mname"><span class="mt"></span>${picked ? '<span class="mtag">Picked</span>' : ''}</span>
      <span class="mlen"></span>${acts}
      <span class="mtail">${pins ? `<button type="button" class="mpin" data-act="pin" aria-pressed="${pinned}">${own('pin')}</button>` : ''}${movable ? `<button type="button" class="mgrip" data-act="grip" aria-describedby="mu-move">${own('grip')}</button>` : '<span class="mgrip"></span>'}</span>`;
    li.querySelector('.mt').textContent = title;
    li.querySelector('.mt').title = title;
    const length = li.querySelector('.mlen');
    length.textContent = lengthText(name);
    length.classList.toggle('bad', lengths.get(name) === null);
    li.querySelector('.mplay').setAttribute('aria-label', `Play ${title}`);
    li.querySelector('[data-act="next"]')?.setAttribute('aria-label', `Play ${title} next`);
    li.querySelector('[data-act="skip"]')?.setAttribute('aria-label', `Skip ${title}`);
    li.querySelector('[data-act="pin"]')?.setAttribute('aria-label', `Pin ${title} to play first`);
    li.querySelector('[data-act="grip"]')?.setAttribute('aria-label', `Move ${title}`);
    return li;
  }

  // A rebuilt list puts the focus back on the same control of the same song, so the keyboard never loses its place.
  function render() {
    const active = document.activeElement;
    const focus = root.contains(active) && active.closest('.mrow') ? { list: active.closest('[data-list]').dataset.list, name: active.closest('.mrow').dataset.name, act: active.dataset.act } : null;
    const { settings, songs, upNext, last } = view;
    const start = picking || settings.nextOnce ? 'pick' : settings.start;
    setSeg('mode', settings.mode, MODES);
    setSeg('start', start, STARTS);
    el('mode-note').textContent = MODE_NOTES[settings.mode];
    el('start-note').hidden = start === 'pick';
    const top = settings.mode === 'order' ? 'Every alarm starts with the first song.' : settings.mode === 'pinned' && settings.pinned.length ? 'Every alarm starts with the pinned songs.' : 'A fresh order for every alarm.';
    el('start-note').textContent = start === 'continue' ? 'After the song the last alarm stopped on.' : top;
    el('pick').hidden = el('once').hidden = start !== 'pick';
    el('pick').innerHTML = '<option value="" disabled>Choose a song</option>';
    for (const { name } of songs) el('pick').append(new Option(songTitle(name), name));
    el('pick').value = settings.nextOnce ?? '';
    el('last').replaceChildren(...(last ? ['Stopped at ', Object.assign(document.createElement('b'), { textContent: songTitle(last.song) }), `, ${songTime(last.atSec)} in`] : ['No alarm has played a song yet.']));
    el('last').classList.toggle('none', !last);
    el('count').textContent = songs.length;
    el('up').replaceChildren(...upNext.map((name, i) => row(name, 'up', i)));
    el('all').replaceChildren(...settings.order.map((name, i) => row(name, 'all', i)));
    markPlaying();
    if (focus) root.querySelector(`[data-list="${focus.list}"] .mrow[data-name="${CSS.escape(focus.name)}"] [data-act="${focus.act}"]`)?.focus();
  }

  // An empty folder or a server that is gone gets a heading and one line in place of the lists.
  function note(lines, error = false) {
    el('note').hidden = !lines;
    el('note').classList.toggle('err', error);
    el('note').replaceChildren(...(lines ? [Object.assign(document.createElement('b'), { textContent: lines[0] }), lines[1]] : []));
    for (const part of root.querySelectorAll('.mup, .mall')) part.hidden = Boolean(lines);
  }

  function show(data) {
    view = data;
    if (data.settings.nextOnce) picking = false;
    note(data.songs.length ? null : ['No songs yet', 'Put mp3, m4a, ogg or wav files in the songs folder. They show up here.']);
    if (!drag) render();
    readLengths();
  }

  async function readLengths() {
    if (reading) return;
    reading = true;
    for (let name; !left && (name = view.songs.find((song) => !lengths.has(song.name))?.name) !== undefined;) {
      lengths.set(name, await readLength(name));
      for (const length of root.querySelectorAll(`.mrow[data-name="${CSS.escape(name)}"] .mlen`)) {
        length.textContent = lengthText(name);
        length.classList.toggle('bad', lengths.get(name) === null);
      }
    }
    reading = false;
  }

  async function load() {
    if (drag) return;
    try {
      const res = await ctx.api('/api/music');
      if (!res.ok) throw new Error(`music ${res.status}`);
      show(await res.json());
    } catch {
      if (!left) note(["Couldn't load the songs", CLOSED], true);
    }
  }

  async function change(method, path, body) {
    try {
      const res = await ctx.api(path, { method, body });
      if (!res.ok) {
        ctx.toast(CHANGED, { error: true });
        return load();
      }
      show(await res.json());
    } catch {
      if (!left) ctx.toast(CLOSED, { error: true });
    }
  }

  // ---- preview: one song at a time, at the speakers' own volume ----

  function markPlaying() {
    for (const li of root.querySelectorAll('.mrow')) {
      const on = li.dataset.name === preview?.name;
      li.classList.toggle('playing', on);
      li.querySelector('.mplay').setAttribute('aria-label', `${on ? 'Stop' : 'Play'} ${songTitle(li.dataset.name)}`);
    }
  }

  function stopPreview() {
    if (!preview) return;
    preview.audio.pause();
    preview.audio.removeAttribute('src');
    preview.audio.load();
    preview = null;
    markPlaying();
  }

  function togglePreview(name) {
    const again = preview?.name === name;
    stopPreview();
    if (again) return;
    const audio = new Audio(`/api/song/${encodeURIComponent(name)}`);
    preview = { name, audio };
    audio.addEventListener('ended', stopPreview);
    audio.play().catch(() => {
      if (preview?.audio !== audio) return;
      stopPreview();
      ctx.toast(`Couldn't play ${songTitle(name)}`, { error: true });
    });
    markPlaying();
  }

  // ---- moving songs ----

  function move(list, from, to) {
    const names = moveTo(draggableNames(list), from, to);
    say(`${songTitle(names[to])} moved to ${to + 1} of ${names.length}`);
    // Shown at once; the server's answer then brings up next in line with it.
    if (list === 'all') {
      view = { ...view, settings: { ...view.settings, order: names } };
      render();
      return change('PUT', '/api/music', { order: names });
    }
    view = { ...view, upNext: [...view.upNext.slice(0, view.upNext.length - names.length), ...names] };
    render();
    return change('PUT', '/api/music', { upNext: names });
  }

  // The row follows the pointer and the rows it passes make room; nothing is saved until it is let go.
  function startDrag(event, grip) {
    const li = grip.closest('.mrow');
    const listEl = li.parentElement;
    const rows = [...listEl.querySelectorAll('.mrow')].filter((other) => other.querySelector('button.mgrip'));
    const from = rows.indexOf(li);
    const firstPlace = Number(rows[0].querySelector('.mn').textContent);
    const pitch = rows.length > 1 ? rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top : li.offsetHeight;
    drag = { li, rows, from, to: from, startY: event.clientY, dy: 0 };
    grip.setPointerCapture(event.pointerId);
    listEl.classList.add('sorting');
    li.classList.add('lift');
    const onMove = (moveEvent) => {
      drag.dy = moveEvent.clientY - drag.startY;
      drag.to = Math.max(0, Math.min(rows.length - 1, from + Math.round(drag.dy / pitch)));
      li.style.transform = `translateY(${drag.dy}px)`;
      rows.forEach((other, i) => {
        if (other === li) return;
        const shift = i > from && i <= drag.to ? -pitch : i < from && i >= drag.to ? pitch : 0;
        other.style.transform = shift ? `translateY(${shift}px)` : '';
      });
      moveTo(rows, from, drag.to).forEach((row, i) => (row.querySelector('.mn').textContent = firstPlace + i));
    };
    const onEnd = () => {
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onEnd);
      grip.removeEventListener('pointercancel', onEnd);
      const { to, dy } = drag;
      drag = null;
      listEl.classList.remove('sorting');
      li.classList.remove('lift');
      rows.forEach((other) => (other.style.transform = ''));
      // An answer that came in while dragging is shown now.
      if (to === from) return render();
      move(listEl.dataset.list, from, to);
      // The dropped row eases from where it was let go into its place.
      const placed = root.querySelector(`[data-list="${listEl.dataset.list}"] .mrow[data-name="${CSS.escape(li.dataset.name)}"]`);
      if (placed && !reducedMotion.matches) placed.animate([{ transform: `translateY(${dy - (to - from) * pitch}px)` }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onEnd);
    grip.addEventListener('pointercancel', onEnd);
  }

  function onKey(event) {
    const grip = event.target.closest('[data-act="grip"]');
    if (!grip || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const list = grip.closest('[data-list]').dataset.list;
    const names = draggableNames(list);
    const from = names.indexOf(grip.closest('.mrow').dataset.name);
    const to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (to >= 0 && to < names.length) move(list, from, to);
  }

  // ---- actions ----

  function onClick(event) {
    const button = event.target.closest('[data-act]');
    if (!button || button.dataset.act === 'grip') return;
    const name = button.closest('.mrow').dataset.name;
    if (button.dataset.act === 'play') return togglePreview(name);
    if (button.dataset.act === 'next') return change('POST', '/api/music/play-next', { name });
    if (button.dataset.act === 'skip') return change('POST', '/api/music/skip', { name });
    const pinned = view.settings.pinned.includes(name) ? view.settings.pinned.filter((other) => other !== name) : [...view.settings.pinned, name];
    change('PUT', '/api/music', { pinned });
  }

  function onPointerDown(event) {
    const grip = event.target.closest('button.mgrip');
    if (grip && event.button === 0 && view) startDrag(event, grip);
  }

  el('mode').addEventListener('change', (event) => change('PUT', '/api/music', { mode: event.target.value }));
  el('start').addEventListener('change', (event) => {
    picking = event.target.value === 'pick';
    if (!picking) return change('PUT', '/api/music', { start: event.target.value, nextOnce: null });
    render();
  });
  el('pick').addEventListener('change', (event) => change('POST', '/api/music/play-next', { name: event.target.value }));
  el('folder').addEventListener('click', async () => {
    try {
      const res = await ctx.api('/api/songs/open', { method: 'POST', body: {} });
      if (!res.ok) ctx.toast(`Couldn't open the folder: ${(await res.json()).error}`, { error: true });
    } catch {
      if (!left) ctx.toast(CLOSED, { error: true });
    }
  });
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('keydown', onKey);
  // Songs dropped into the folder show up as soon as the window is back in front.
  addEventListener('focus', load);

  // Shown once styled; the shell's focus on the heading could not land while it was hidden.
  Promise.all([loadStyles('/music.css'), load()]).then(() => {
    if (left) return;
    root.hidden = false;
    if (document.activeElement === document.body) root.querySelector('h1').focus({ preventScroll: true });
  });

  return {
    unmount() {
      left = true;
      stopPreview();
      removeEventListener('focus', load);
    },
  };
}
