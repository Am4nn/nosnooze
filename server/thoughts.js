import { readFileSync } from 'node:fs';
import { readOwn } from './own-thoughts.js';
import * as store from './store.js';

const LIBRARY_FILE = new URL('../content/thoughts.json', import.meta.url);
const HISTORY = 'thoughts-shown';
const HIDDEN = 'thoughts-hidden';

export const loadLibrary = () => JSON.parse(readFileSync(LIBRARY_FILE, 'utf8'));

// The alarm reads this too, so a damaged file hides nothing rather than costing the morning its thought.
export function readHidden() {
  let ids;
  try {
    ids = store.read(HIDDEN, []);
  } catch {
    return [];
  }
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
}

// Only the built-in lines are hidden; their own lines are deleted instead.
export function setHidden(id, hidden) {
  if (!loadLibrary().some((t) => t.id === id)) return false;
  const others = readHidden().filter((other) => other !== id);
  store.write(HIDDEN, hidden ? [...others, id] : others);
  return true;
}

const shownLibrary = () => {
  const hidden = readHidden();
  return loadLibrary().filter((t) => !hidden.includes(t.id));
};

const isThought = (t) => typeof t?.id === 'string' && t.id !== '' && typeof t.text === 'string' && t.text !== '';

// Lines not yet shown come first; once every line has had its morning, the cycle starts over.
export function pickThought(library, shown, rng) {
  const valid = library.filter(isThought);
  if (valid.length === 0) return null;
  const unseen = valid.filter((t) => !shown.includes(t.id));
  const pool = unseen.length ? unseen : valid;
  const thought = pool[Math.floor(rng() * pool.length)];
  return { thought, shown: [...(unseen.length ? shown : []), thought.id] };
}

// Keyed by the alarm session so a reopened alarm page shows the same line instead of using up another.
export function nextThought(key, { library = [...shownLibrary(), ...readOwn()], rng = Math.random } = {}) {
  const history = store.read(HISTORY, null);
  const current = history?.current;
  if (key !== null && current?.key === key) {
    const same = library.find((t) => isThought(t) && t.id === current.id);
    if (same) return same;
  }
  const shown = Array.isArray(history?.shown) ? history.shown.filter((id) => typeof id === 'string') : [];
  const picked = pickThought(library, shown, rng);
  if (!picked) return null;
  store.write(HISTORY, { shown: picked.shown, current: { key, id: picked.thought.id } });
  return picked.thought;
}
