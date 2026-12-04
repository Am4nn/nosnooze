import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadStyles, pageContext, request, startAlarm } from '../public/js/app-window.js';
import { restoreDraft } from '../public/js/settings-draft.js';
import { fixFor } from '../public/js/check-rows.js';

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

test('a page acts through the shell only while it is shown; once left, its handle does nothing', async () => {
  const calls = [];
  const shell = {
    api: async (path) => (calls.push(['api', path]), 'response'),
    navigate: (hash) => calls.push(['navigate', hash]),
    setCameraState: (state) => calls.push(['camera', state]),
    toast: (text) => calls.push(['toast', text]),
    setFixCount: (count) => calls.push(['fixes', count]),
  };
  const page = pageContext(shell);
  assert.equal(await page.ctx.api('/api/x'), 'response');
  page.ctx.setCameraState('on');
  page.close();
  page.ctx.setCameraState('off');
  page.ctx.navigate('#/test');
  page.ctx.toast('late');
  page.ctx.setFixCount(3);
  await assert.rejects(page.ctx.api('/api/y'));
  assert.deepEqual(calls, [['api', '/api/x'], ['camera', 'on']]);
});

test('requests carry JSON, and only a plain object body is encoded', async () => {
  const sent = [];
  globalThis.fetch = async (path, options) => sent.push([path, options.headers['Content-Type'], options.body]);
  const blob = new Blob(['raw']);
  await request('/a', { method: 'PUT', body: { on: true } });
  await request('/b', { method: 'PUT', body: '{"text":"as is"}' });
  await request('/c', { method: 'PUT', body: blob });
  await request('/d');
  assert.deepEqual(sent.map(([path, type, body]) => [path, type, body]), [
    ['/a', 'application/json', '{"on":true}'],
    ['/b', 'application/json', '{"text":"as is"}'],
    ['/c', 'application/json', blob],
    ['/d', 'application/json', undefined],
  ]);
});

test('a start the server took closes the app window once the answer is in; a refused or failed one leaves it open', async () => {
  const answer = (status) => async (path, options) => ({ ok: status === 200, status, json: async () => ({ path, keepalive: options.keepalive }) });
  let closes = 0;
  const closeWindow = () => (closes += 1);
  globalThis.fetch = answer(409);
  assert.equal((await startAlarm('/api/alarm/rehearse', { countdownSec: 30 }, closeWindow)).status, 409);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(startAlarm('/api/alarm/rehearse', { countdownSec: 30 }, closeWindow));
  assert.equal(closes, 0);
  globalThis.fetch = answer(200);
  assert.deepEqual((await startAlarm('/api/alarm/early', {}, closeWindow)).data, { path: '/api/alarm/early', keepalive: true });
  assert.equal(closes, 1);
});

test('unsaved Settings come back after a page change only while the saved settings are the ones they were made against', () => {
  const saved = { weekdays: { mon: '06:30' }, reminderTime: '23:30' };
  const draft = { weekdays: { mon: '07:00' }, reminderTime: '23:30' };
  assert.deepEqual(restoreDraft({ saved, draft }, { ...saved }), { draft, stale: false });
  assert.deepEqual(restoreDraft({ saved, draft }, { ...saved, reminderTime: '22:00' }), { draft: null, stale: true });
  assert.deepEqual(restoreDraft(null, saved), { draft: null, stale: false });
});

test('a failed check suggests the fix for the problem it found', () => {
  assert.equal(fixFor('volume', 'Speakers (Realtek) is muted'), 'Unmute it, then retest.');
  assert.equal(fixFor('volume', 'Speakers (Realtek) is at 0%'), 'Turn it up, then retest.');
  assert.equal(fixFor('volume', 'no audio device'), 'Turn the speakers on and check they are the default device, then retest.');
  assert.equal(fixFor('songs', 'No songs in the songs folder'), 'Put mp3, m4a, ogg or wav files in the songs folder, then retest.');
  assert.equal(fixFor('wakeTimers', String.raw`Run windows\setup.ps1 as admin`), undefined);
});

test('a sleep test that already says what to try adds no fix of its own', () => {
  assert.equal(fixFor('sleep', 'Woke after 8 s from a USB device, not the timer · try again without touching anything'), null);
  assert.equal(fixFor('sleep', "Didn't sleep"), 'Retest. If it fails again, check the power plan.');
});

test('a page stylesheet is added once, and showing the page again never waits on it, even after it failed to load', async () => {
  const added = [];
  const realDocument = globalThis.document;
  globalThis.document = { createElement: () => new EventTarget(), head: { append: (link) => added.push(link) } };
  const settled = (promise) => Promise.race([promise.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 50))]);
  try {
    const first = loadStyles('/page.css');
    assert.deepEqual(added.map(({ rel, href }) => [rel, href]), [['stylesheet', '/page.css']]);
    added[0].dispatchEvent(new Event('error'));
    assert.equal(await settled(first), true);
    assert.equal(await settled(loadStyles('/page.css')), true);
    assert.equal(added.length, 1);
  } finally {
    globalThis.document = realDocument;
  }
});
