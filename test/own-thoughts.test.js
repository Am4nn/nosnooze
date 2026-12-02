import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-own-'));
process.env.DATA_DIR = dataDir;
const { addOwn, readOwn, removeOwn } = await import('../server/own-thoughts.js');
const { loadLibrary, nextThought } = await import('../server/thoughts.js');
const store = await import('../server/store.js');

after(() => rmSync(dataDir, { recursive: true, force: true }));
beforeEach(() => store.write('thoughts-own', []));

const LIBRARY = [{ id: 'seneca-begin', text: 'Begin at once to live.', author: 'Seneca' }];
const NOW = new Date(2026, 11, 2, 23, 10);

test('a new line is tidied, attributed to You, dated today and saved first', () => {
  addOwn('First line.', LIBRARY, NOW);
  const { thought } = addOwn('  The phone   stays on\nthe desk.  ', LIBRARY, NOW);
  assert.match(thought.id, /^own-/);
  const { id, ...rest } = thought;
  assert.ok(id);
  assert.deepEqual(rest, { text: 'The phone stays on the desk.', author: 'You', work: null, translator: null, locator: null, source: null, verified: '2026-12-02' });
  assert.deepEqual(readOwn().map((t) => t.text), ['The phone stays on the desk.', 'First line.']);
  assert.deepEqual(JSON.parse(readFileSync(join(dataDir, 'thoughts-own.json'), 'utf8')), readOwn());
});

test('lines saved under an earlier author name read back as You', () => {
  writeFileSync(join(dataDir, 'thoughts-own.json'), JSON.stringify([{ id: 'own-1', text: 'Old line.', author: 'Someone' }]));
  assert.deepEqual(readOwn().map((t) => t.author), ['You']);
});

test('empty, too long, repeated or non-text lines are refused and nothing is saved', () => {
  addOwn('Mine already.', LIBRARY, NOW);
  for (const text of ['', '   ', 'x'.repeat(221), 'begin at once to LIVE.', ' mine   already. ', 42, undefined]) {
    assert.equal(typeof addOwn(text, LIBRARY, NOW).error, 'string', String(text));
  }
  assert.equal(readOwn().length, 1);
  assert.ok(addOwn('x'.repeat(220), LIBRARY, NOW).thought);
});

test('removing takes out only that own line and reports a line it does not have', () => {
  const { thought: keep } = addOwn('Keep me.', LIBRARY, NOW);
  const { thought: gone } = addOwn('Gone soon.', LIBRARY, NOW);
  assert.equal(removeOwn(gone.id), true);
  assert.deepEqual(readOwn(), [keep]);
  assert.equal(removeOwn(gone.id), false);
  assert.equal(removeOwn('seneca-begin'), false);
});

test('a damaged own-lines file reads as no lines, or only its valid ones', () => {
  writeFileSync(join(dataDir, 'thoughts-own.json'), '[{"id": "own-a", "te');
  assert.deepEqual(readOwn(), []);
  assert.ok(nextThought('2026-12-04T06:30:00.000Z', { rng: () => 0 }));
  store.write('thoughts-own', { text: 'not a list' });
  assert.deepEqual(readOwn(), []);
  store.write('thoughts-own', [null, { id: 5, text: 'x' }, { id: 'own-a', text: 'Fine.' }]);
  assert.deepEqual(readOwn(), [{ id: 'own-a', text: 'Fine.', author: 'You' }]);
});

test('the daily picker draws their own lines too', () => {
  const library = loadLibrary();
  store.write('thoughts-shown', { shown: library.map((t) => t.id), current: null });
  const { thought } = addOwn('Up before the phone.', library, NOW);
  assert.equal(nextThought('2026-12-03T06:30:00.000Z', { rng: () => 0 }).id, thought.id);
});
