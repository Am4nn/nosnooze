import { randomUUID } from 'node:crypto';
import * as store from './store.js';
import { localStamp } from './system.js';

const FILE = 'thoughts-own';
// The longest line the thought screen can show at its smallest size.
const MAX_LENGTH = 220;
const AUTHOR = 'You';

const isLine = (t) => typeof t?.id === 'string' && typeof t.text === 'string';
const sameText = (a, b) => a.toLowerCase() === b.toLowerCase();

// The alarm draws from these too, so a damaged file reads as empty rather than costing the morning its thought.
export function readOwn() {
  let saved;
  try {
    saved = store.read(FILE, []);
  } catch {
    return [];
  }
  // Every line here is the user's, including ones saved under an earlier author name.
  return Array.isArray(saved) ? saved.filter(isLine).map((t) => ({ ...t, author: AUTHOR })) : [];
}

// The newest line goes first, so it tops the list it was just added to.
export function addOwn(text, library, now) {
  if (typeof text !== 'string') return { error: 'text must be a string' };
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return { error: 'Write a line first.' };
  if (line.length > MAX_LENGTH) return { error: `Keep it under ${MAX_LENGTH} characters so it fits the screen.` };
  const own = readOwn();
  if ([...library, ...own].some((t) => typeof t?.text === 'string' && sameText(t.text, line))) return { error: 'That line is already in the list.' };
  const thought = { id: `own-${randomUUID()}`, text: line, author: AUTHOR, work: null, translator: null, locator: null, source: null, verified: localStamp(now).slice(0, 10) };
  store.write(FILE, [thought, ...own]);
  return { thought };
}

export function removeOwn(id) {
  const own = readOwn();
  const kept = own.filter((t) => t.id !== id);
  if (kept.length === own.length) return false;
  store.write(FILE, kept);
  return true;
}
