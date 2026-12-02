// Thoughts: one readable column. Their own lines can be deleted; built-in ones hidden and restored.
import { api, icon } from '../app-window.js';

// The longest line the thought screen can show at its smallest size.
const MAX_LENGTH = 220;
const CLOSED = "NoSnooze isn't running. Open it again from the shortcut.";

const TEMPLATE = `<div class="thoughts">
  <div class="phead">
    <div class="phd"><h1 class="lg" tabindex="-1">Thoughts</h1></div>
    <p class="psub">One shows for 15 s the first time you stand. None repeats until all have shown.</p>
    <form class="addrow" data-el="form" novalidate>
      <div class="addfield">
        <input class="fld" data-el="text" autocomplete="off" placeholder="Add a line you want to wake up to" aria-label="A line you want to wake up to">
        <span class="cnt" data-el="cnt" aria-hidden="true">0 / ${MAX_LENGTH}</span>
      </div>
      <button type="submit" class="btn" data-el="add" disabled>Add</button>
    </form>
    <p class="msg" data-el="msg" role="status"></p>
  </div>
  <div class="pbody" data-el="list">
    <section class="sec"><h2 class="st"><span>Yours · <b data-el="own-count">0</b></span></h2><div class="lines" data-el="own"></div></section>
    <section class="sec"><div class="st"><h2>Built in · <b data-el="lib-count">0</b></h2><span class="hidn end" data-el="hidn">${icon('eyeoff')}Hidden <b data-el="hid-count"></b><button type="button" class="lnk" data-el="restore">Restore</button></span></div><div class="lines" data-el="lib"></div></section>
  </div>
</div>`;

const tidy = (text) => text.replace(/\s+/g, ' ').trim();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const source = (t) => [t.author, [t.work, t.locator].filter(Boolean).join(', '), t.translator && `tr. ${t.translator}`].filter(Boolean).join(' · ');

export function mount(root) {
  root.innerHTML = TEMPLATE;
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  let thoughts = [];

  function showMessage(text) {
    el('msg').innerHTML = text ? icon('x') : '';
    el('msg').append(text);
  }

  function syncField() {
    const length = tidy(el('text').value).length;
    const over = length > MAX_LENGTH;
    el('cnt').textContent = `${length} / ${MAX_LENGTH}`;
    el('cnt').classList.toggle('over', over);
    el('text').setAttribute('aria-invalid', String(over));
    el('add').disabled = !length || over;
    showMessage(over ? `Keep it under ${MAX_LENGTH} characters so it fits the screen.` : '');
  }

  function line(thought) {
    const row = document.createElement('div');
    row.className = 'th';
    row.dataset.id = thought.id;
    row.innerHTML = `<div><p class="q"></p>${thought.own ? '' : '<p class="s"></p>'}</div><button type="button" class="btn ghost act">${icon(thought.own ? 'x' : 'eyeoff')}${thought.own ? 'Delete' : 'Hide'}</button>`;
    row.querySelector('.q').textContent = thought.text;
    if (!thought.own) row.querySelector('.s').textContent = source(thought);
    const action = row.querySelector('.act');
    action.setAttribute('aria-label', `${thought.own ? 'Delete' : 'Hide'} “${thought.text}”`);
    action.addEventListener('click', () => (thought.own ? remove(thought, row) : hide(thought, row)));
    return row;
  }

  // The first count is just shown; a later change pops.
  function popCount(name, value) {
    const node = el(name);
    if (node.textContent === String(value)) return;
    const first = node.textContent === '';
    node.textContent = value;
    if (!first && !reducedMotion.matches) node.animate([{ transform: 'scale(.4)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .9, .3, 1.3)' });
  }

  function render() {
    const own = thoughts.filter((t) => t.own);
    const shown = thoughts.filter((t) => !t.own && !t.hidden);
    const hidden = thoughts.filter((t) => t.hidden).length;
    el('own-count').textContent = own.length;
    el('lib-count').textContent = shown.length;
    popCount('hid-count', hidden);
    el('hidn').classList.toggle('none', !hidden);
    el('restore').disabled = !hidden;
    if (own.length) el('own').replaceChildren(...own.map(line));
    else el('own').innerHTML = '<p class="empty">None yet. Add a line above.</p>';
    el('lib').replaceChildren(...shown.map(line));
  }

  // The row slides out and the rows below glide up into its place.
  async function slideOut(row) {
    if (reducedMotion.matches) return row.remove();
    await row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(28px)' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' }).finished;
    const below = [...root.querySelectorAll('.th')].filter((other) => row.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
    const before = below.map((other) => other.getBoundingClientRect().top);
    row.remove();
    below.forEach((other, i) => {
      const shift = before[i] - other.getBoundingClientRect().top;
      if (shift) other.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    });
  }

  async function change(row, request, update) {
    row.querySelector('.act').disabled = true;
    try {
      const { ok, data } = await request();
      if (!ok) {
        row.querySelector('.act').disabled = false;
        return showMessage(data.error);
      }
    } catch {
      row.querySelector('.act').disabled = false;
      return showMessage(CLOSED);
    }
    showMessage('');
    // The focus goes on to the line that takes this one's place, or the one above it, or back to the add field.
    const nextId = (row.nextElementSibling ?? row.previousElementSibling)?.dataset.id;
    await slideOut(row);
    update();
    render();
    const next = [...root.querySelectorAll('.th')].find((other) => other.dataset.id === nextId);
    (next?.querySelector('.act') ?? el('text')).focus();
  }

  const remove = (thought, row) => change(row, () => api('DELETE', `/api/thoughts/${encodeURIComponent(thought.id)}`), () => (thoughts = thoughts.filter((t) => t !== thought)));
  const hide = (thought, row) => change(row, () => api('POST', `/api/thoughts/${encodeURIComponent(thought.id)}/hide`, {}), () => (thought.hidden = true));

  async function restore() {
    el('restore').disabled = true;
    try {
      for (const thought of thoughts.filter((t) => t.hidden)) {
        const { ok } = await api('POST', `/api/thoughts/${encodeURIComponent(thought.id)}/restore`, {});
        if (ok) thought.hidden = false;
      }
      showMessage('');
    } catch {
      showMessage(CLOSED);
    }
    render();
  }

  async function add(event) {
    event.preventDefault();
    if (el('add').disabled) return;
    el('add').disabled = true;
    try {
      const { ok, data } = await api('POST', '/api/thoughts', { text: el('text').value });
      if (ok) {
        el('text').value = '';
        thoughts = [data, ...thoughts];
        render();
        el('list').scrollTop = 0;
      }
      syncField();
      if (!ok) showMessage(data.error);
    } catch {
      syncField();
      showMessage(CLOSED);
    }
  }

  el('text').addEventListener('input', syncField);
  el('form').addEventListener('submit', add);
  el('restore').addEventListener('click', restore);
  syncField();
  (async () => {
    try {
      const { ok, data } = await api('GET', '/api/thoughts');
      if (!ok) throw new Error(data.error);
      thoughts = data;
      render();
    } catch {
      el('list').innerHTML = `<p class="empty err">Couldn't load the thoughts. ${CLOSED}</p>`;
    }
  })();

  return { unmount() {} };
}
