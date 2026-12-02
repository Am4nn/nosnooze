import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seededRng } from './helpers/body.js';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-'));
process.env.DATA_DIR = dataDir;
const { loadLibrary, nextThought, pickThought, readHidden, setHidden } = await import('../server/thoughts.js');
const store = await import('../server/store.js');

after(() => rmSync(dataDir, { recursive: true, force: true }));

const line = (id) => ({ id, text: `Line ${id}.`, author: 'Seneca', work: 'Letters', translator: null, locator: '1' });
const LIBRARY = ['a', 'b', 'c', 'd'].map(line);

test('no line repeats until every line has been shown, then the cycle starts over', () => {
  const rng = seededRng(7);
  let shown = [];
  const seen = [];
  for (let i = 0; i < LIBRARY.length; i++) {
    ({ thought: { id: seen[i] }, shown } = pickThought(LIBRARY, shown, rng));
  }
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c', 'd']);
  const next = pickThought(LIBRARY, shown, rng);
  assert.deepEqual(next.shown, [next.thought.id]);
});

test('entries without an id or text are never picked, and an empty library gives nothing', () => {
  const library = [null, { id: 'x' }, { text: 'No id.' }, { id: 7, text: 'Number id.' }, { id: 'ok', text: '' }, line('good')];
  for (let seed = 1; seed <= 20; seed++) assert.equal(pickThought(library, [], seededRng(seed)).thought.id, 'good');
  assert.equal(pickThought([{ id: 'x' }], [], Math.random), null);
});

test('shown ids are saved, so a later run keeps skipping them', () => {
  const first = nextThought('2026-12-03T06:30:00.000Z', { library: LIBRARY, rng: () => 0 });
  assert.equal(first.id, 'a');
  assert.deepEqual(JSON.parse(readFileSync(join(dataDir, 'thoughts-shown.json'), 'utf8')).shown, ['a']);
  const second = nextThought('2026-12-04T06:30:00.000Z', { library: LIBRARY, rng: () => 0 });
  assert.equal(second.id, 'b');
});

test('the same session gets the same line back instead of spending a new one', () => {
  store.write('thoughts-shown', { shown: [], current: null });
  const key = '2026-12-05T06:30:00.000Z';
  const first = nextThought(key, { library: LIBRARY, rng: () => 0.9 });
  assert.deepEqual(nextThought(key, { library: LIBRARY, rng: () => 0 }), first);
  assert.deepEqual(store.read('thoughts-shown').shown, [first.id]);
});

test('a malformed saved history is treated as nothing shown', () => {
  store.write('thoughts-shown', { shown: 'a,b', current: 5 });
  assert.equal(nextThought('k1', { library: LIBRARY, rng: () => 0 }).id, 'a');
  store.write('thoughts-shown', { shown: ['a', 3, null], current: { key: 'k1', id: 'gone' } });
  assert.equal(nextThought('k1', { library: LIBRARY, rng: () => 0 }).id, 'b');
});

test('the daily pick skips hidden built-in lines until they are restored', () => {
  const library = loadLibrary();
  store.write('thoughts-shown', { shown: [], current: null });
  for (const t of library.slice(1)) assert.equal(setHidden(t.id, true), true);
  for (const key of ['h1', 'h2', 'h3']) assert.equal(nextThought(key, { rng: () => 0.99 }).id, library[0].id);
  assert.equal(setHidden(library[1].id, false), true);
  assert.equal(nextThought('h4', { rng: () => 0.99 }).id, library[1].id);
  for (const t of library) setHidden(t.id, false);
  assert.deepEqual(readHidden(), []);
});

test('only built-in lines can be hidden, and a damaged hidden list hides nothing', () => {
  assert.equal(setHidden('own-123', true), false);
  assert.deepEqual(readHidden(), []);
  writeFileSync(join(dataDir, 'thoughts-hidden.json'), '{not json');
  assert.deepEqual(readHidden(), []);
  store.write('thoughts-hidden', ['a', 7, null, 'b']);
  assert.deepEqual(readHidden(), ['a', 'b']);
  store.write('thoughts-hidden', []);
});

test('the shipped library is valid and every line fits the 220-character limit', () => {
  const library = JSON.parse(readFileSync(new URL('../content/thoughts.json', import.meta.url), 'utf8'));
  assert.ok(library.length > 0);
  assert.equal(new Set(library.map((t) => t.id)).size, library.length);
  for (const t of library) assert.ok(typeof t.text === 'string' && t.text.length <= 220, t.id);
});
