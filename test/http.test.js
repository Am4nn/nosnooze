import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');
const { AlarmController, STOP_PHRASE } = await import('../server/alarm.js');
const store = await import('../server/store.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');
const { defaultSettings } = await import('../server/schedule.js');

const CSP = "default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:";
let server;
let rearm = async () => {};
let skips = 0;
let alarm;
const lifetime = { beats: 0, exits: 0, uiBeat: () => (lifetime.beats += 1), exit: () => (lifetime.exits += 1) };
let port;

before(async () => {
  const system = { prepareAudio: async () => {}, openAlarmPage: async () => {}, keepAwake: () => {}, backupSound: () => {}, keepDisplayOn: () => {}, lamp: async () => {} };
  alarm = new AlarmController({ system, store, clock: { now: () => new Date() }, vision: { warm: () => {}, release: () => {} }, volume: createVolumeKeeper({ system, store }) });
  const routes = createRoutes(alarm, { rearm: () => rearm(), skip: async () => (skips += 1) }, lifetime);
  routes.set('GET /test/vanished', async () => {
    const file = join(dataDir, 'vanished.bin');
    writeFileSync(file, 'x');
    unlinkSync(file);
    return { status: 200, file };
  });
  routes.set('GET /test/module', async () => {
    const file = join(dataDir, 'module.mjs');
    writeFileSync(file, 'export {};');
    return { status: 200, file };
  });
  routes.set('GET /test/big', async () => {
    const file = join(dataDir, 'big.bin');
    writeFileSync(file, Buffer.alloc(32 * 1024 * 1024));
    return { status: 200, file };
  });
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const definedOnly = (headers) => Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined));

function request(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: definedOnly(headers) }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

const putSettings = (body, overrides = {}) =>
  request('PUT', '/api/settings', {
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      'Content-Type': 'application/json',
      ...overrides,
    },
    body: JSON.stringify(body),
  });

test('every response carries the exact CSP', async () => {
  for (const path of ['/api/settings', '/app.html', '/nope']) {
    assert.equal((await request('GET', path)).headers['content-security-policy'], CSP, path);
  }
  assert.equal((await putSettings(defaultSettings(), { Origin: 'http://evil.test' })).headers['content-security-policy'], CSP);
});

test('rejects a foreign Origin', async () => {
  assert.equal((await putSettings(defaultSettings(), { Origin: 'http://evil.test' })).status, 403);
});

test('rejects a foreign Host', async () => {
  assert.equal((await putSettings(defaultSettings(), { Host: 'attacker.test:4748' })).status, 403);
});

test('refuses a foreign Host on every request, reads and files too', async () => {
  for (const path of ['/api/settings', '/api/stop-phrase', '/app.html']) {
    assert.equal((await request('GET', path, { headers: { Host: 'attacker.test:4748' } })).status, 403, path);
  }
  assert.equal((await request('GET', '/api/settings', { headers: { Host: `localhost:${port}` } })).status, 200);
});

test('rejects a missing Origin', async () => {
  assert.equal((await putSettings(defaultSettings(), { Origin: undefined })).status, 403);
});

test('rejects a form content type', async () => {
  assert.equal((await putSettings(defaultSettings(), { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
});

test('takes JSON itself as the content type, with or without a charset, and no look-alike', async () => {
  assert.equal((await putSettings(defaultSettings(), { 'Content-Type': 'application/jsonp' })).status, 415);
  assert.equal((await putSettings(defaultSettings(), { 'Content-Type': 'application/json; charset=utf-8' })).status, 200);
});

test('accepts localhost as the host', async () => {
  const res = await putSettings(defaultSettings(), { Host: `localhost:${port}`, Origin: `http://localhost:${port}` });
  assert.equal(res.status, 200);
});

test('saves valid settings and reads them back', async () => {
  const settings = { ...defaultSettings(), reminderTime: '22:15' };
  assert.equal((await putSettings(settings)).status, 200);
  const res = await request('GET', '/api/settings');
  assert.deepEqual(JSON.parse(res.text), settings);
});

test('settings saved before the name existed read back with an empty name', async () => {
  const { name, ...older } = defaultSettings();
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify(older));
  assert.equal(JSON.parse((await request('GET', '/api/settings')).text).name, '');
});

test('settings saved before the morning extras existed read back with every switch off and no plan, and save back as they are', async () => {
  const { extras, plan, ...older } = defaultSettings();
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ ...older, reminderTime: '22:40' }));
  const loaded = JSON.parse((await request('GET', '/api/settings')).text);
  assert.deepEqual(loaded, { ...defaultSettings(), reminderTime: '22:40' });
  assert.equal((await putSettings(loaded)).status, 200);
});

test('settings saved before the washroom limit existed read back with 40 min, and save back as they are', async () => {
  const { washroomMinutes, ...older } = defaultSettings();
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify(older));
  const loaded = JSON.parse((await request('GET', '/api/settings')).text);
  assert.equal(loaded.washroomMinutes, 40);
  assert.equal((await putSettings(loaded)).status, 200);
});

test('settings saved before the recording switch existed read back with it on, and save back as they are', async () => {
  const { recordCamera, ...older } = defaultSettings();
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify(older));
  const loaded = JSON.parse((await request('GET', '/api/settings')).text);
  assert.equal(loaded.recordCamera, true);
  assert.equal((await putSettings(loaded)).status, 200);
});

test('settings saved before the voice guide existed read back with it off, and save back as they are', async () => {
  const { voice, ...older } = { ...defaultSettings().extras, selfie: true };
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ ...defaultSettings(), extras: older }));
  const loaded = JSON.parse((await request('GET', '/api/settings')).text);
  assert.deepEqual(loaded.extras, { ...older, voice: false });
  assert.equal((await putSettings(loaded)).status, 200);
});

test('settings saved with a morning extra since removed read back without it, and save back as they are', async () => {
  const extras = { ...defaultSettings().extras, squats: true };
  writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ ...defaultSettings(), extras: { ...extras, quieter: true } }));
  const loaded = JSON.parse((await request('GET', '/api/settings')).text);
  assert.deepEqual(loaded, { ...defaultSettings(), extras });
  assert.equal((await putSettings(loaded)).status, 200);
});

test('invalid settings give 400 with the validation error', async () => {
  const res = await putSettings({ ...defaultSettings(), reminderTime: '24:00' });
  assert.equal(res.status, 400);
  assert.match(JSON.parse(res.text).error, /reminderTime/);
});

test('malformed JSON gives 400', async () => {
  const res = await request('PUT', '/api/settings', {
    headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
    body: '{nope',
  });
  assert.equal(res.status, 400);
});

test('a body over the 1 MB limit gives 413', async () => {
  assert.equal((await putSettings({ ...defaultSettings(), name: 'x'.repeat(1_000_000) })).status, 413);
});

test('next alarm is an ISO time', async () => {
  const { at } = JSON.parse((await request('GET', '/api/next')).text);
  assert.ok(!Number.isNaN(Date.parse(at)));
});

test('serves public files', async () => {
  const res = await request('GET', '/app.html');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
});

test('serves .mjs as JavaScript so module scripts load', async () => {
  assert.match((await request('GET', '/test/module')).headers['content-type'], /text\/javascript/);
});

// The address parser already folds plain and %2e dots; encoded slashes and backslashes only turn into a way up once
// decoded, so those reach the server's own check.
test('does not traverse out of public/', async () => {
  for (const path of ['/../server/main.js', '/%2e%2e/server/main.js', '/..%2fserver/main.js', '/..%5cserver%5cmain.js']) {
    assert.equal((await request('GET', path)).status, 404, path);
  }
});

test('a file that disappears before it is sent gives 404 and the server survives', async () => {
  assert.equal((await request('GET', '/test/vanished')).status, 404);
  assert.equal((await request('GET', '/api/settings')).status, 200);
});

test('a client that aborts mid-download does not break the server', async () => {
  await new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/test/big' }, (res) => {
      res.once('data', () => {
        req.destroy();
        resolve();
      });
    });
    req.on('error', () => {});
    setTimeout(() => reject(new Error('no data')), 5000).unref();
  });
  assert.equal((await request('GET', '/api/settings')).status, 200);
});

const post = (path, body) =>
  request('POST', path, {
    headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('the alarm routes report, reject a wrong phrase, and stop', async () => {
  await alarm.start('morning');
  assert.equal(JSON.parse((await request('GET', '/api/alarm')).text).phase, 'ringing');
  assert.equal((await post('/api/alarm/heartbeat', {})).status, 200);
  assert.equal((await post('/api/alarm/stop', { phrase: 'stop' })).status, 400);
  const stopped = await post('/api/alarm/stop', { phrase: 'I am awake and I choose to stop this alarm' });
  assert.equal(JSON.parse(stopped.text).phase, 'stopped');
});

test('the stop phrase comes from the server, so Settings and the tray show the one it checks', async () => {
  const { phrase } = JSON.parse((await request('GET', '/api/stop-phrase')).text);
  assert.equal(phrase, STOP_PHRASE);
});

test('a failed task registration still saves the settings and tells the page', async () => {
  rearm = async () => { throw new Error('schtasks failed'); };
  try {
    const settings = { ...defaultSettings(), reminderTime: '21:05' };
    const res = await putSettings(settings);
    assert.equal(res.status, 500);
    assert.match(JSON.parse(res.text).error, /Saved, but .*schtasks failed/);
    assert.deepEqual(JSON.parse((await request('GET', '/api/settings')).text), settings);
  } finally {
    rearm = async () => {};
  }
});

test('the page heartbeat is recorded', async () => {
  const before = lifetime.beats;
  assert.equal((await post('/api/ui/heartbeat', {})).status, 200);
  assert.equal(lifetime.beats, before + 1);
});

// Chrome slows a hidden window's beat, so the alarm waits longer for it to hear the ask to close.
test('the app window says with each beat whether it is hidden', async () => {
  const hidden = [];
  const routes = createRoutes(alarm, {}, lifetime, undefined, { appWindow: { beat: (value) => (hidden.push(value), {}) } });
  const beat = routes.get('POST /api/ui/heartbeat');
  for (const body of [{ hidden: true }, { hidden: false }, {}, { hidden: 'yes' }, undefined]) await beat({}, body);
  assert.deepEqual(hidden, [true, false, false, false, false]);
});

test('a page asked for by the tray reaches the open app window once, with its next heartbeat', async () => {
  assert.equal((await post('/api/ui/route', { route: 'test' })).status, 200);
  assert.deepEqual(JSON.parse((await post('/api/ui/heartbeat', {})).text), { route: 'test', notice: null, close: false });
  assert.deepEqual(JSON.parse((await post('/api/ui/heartbeat', {})).text), { route: null, notice: null, close: false });
  for (const body of [{ route: 'alarm' }, { route: '../x' }, {}, undefined]) assert.equal((await post('/api/ui/route', body)).status, 400, JSON.stringify(body));
});

test('quit exits at once when no alarm is pending', async () => {
  const before = lifetime.exits;
  assert.equal((await post('/api/quit', {})).status, 200);
  assert.equal(lifetime.exits, before + 1);
});

test('quit during a ringing alarm needs the stop phrase and stops the alarm first', async () => {
  await alarm.start('morning');
  const before = lifetime.exits;
  assert.equal((await post('/api/quit', {})).status, 400);
  assert.equal((await post('/api/quit', { phrase: 'quit' })).status, 400);
  assert.equal(lifetime.exits, before);
  assert.equal((await post('/api/quit', { phrase: 'I am awake and I choose to stop this alarm' })).status, 200);
  assert.equal(JSON.parse((await request('GET', '/api/alarm')).text).phase, 'stopped');
  assert.equal(lifetime.exits, before + 1);
});

test('quit with a re-check pending needs the stop phrase', async () => {
  await alarm.start('morning');
  assert.equal((await post('/api/alarm/pass', { startedAt: alarm.current().startedAt, upAt: null, tasks: [] })).status, 200);
  const before = lifetime.exits;
  assert.equal((await post('/api/quit', {})).status, 400);
  assert.equal((await post('/api/quit', { phrase: 'i am awake and i choose to stop this alarm' })).status, 200);
  assert.equal(lifetime.exits, before + 1);
});

test('quit shortly before the alarm needs the stop phrase', async () => {
  const saved = store.read('armed', null);
  store.write('armed', { at: new Date(Date.now() + 90_000).toISOString() });
  try {
    const before = lifetime.exits;
    assert.equal((await post('/api/quit', {})).status, 400);
    assert.equal(lifetime.exits, before);
    assert.equal(skips, 0);
    assert.equal((await post('/api/quit', { phrase: 'i am awake and i choose to stop this alarm' })).status, 200);
    assert.equal(lifetime.exits, before + 1);
    assert.equal(skips, 1);
  } finally {
    store.write('armed', saved ?? { at: null });
  }
});

const sameOriginHeaders = () => ({ Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' });
const remove = (path, overrides = {}) => request('DELETE', path, { headers: { ...sameOriginHeaders(), ...overrides } });
const putLast = (body) => request('PUT', '/api/checks/last', { headers: sameOriginHeaders(), body: JSON.stringify(body) });
const getJson = async (path) => JSON.parse((await request('GET', path)).text);

test('thoughts lists the library and own lines are marked and the newest comes first', async () => {
  const before = await getJson('/api/thoughts');
  assert.ok(before.length > 0);
  assert.ok(before.every((t) => t.own === false));
  const first = JSON.parse((await post('/api/thoughts', { text: 'Feet on the floor first.' })).text);
  const second = await post('/api/thoughts', { text: '  Water, then the window. ' });
  assert.equal(second.status, 200);
  const added = JSON.parse(second.text);
  assert.deepEqual([added.text, added.author, added.source, added.own], ['Water, then the window.', 'You', null, true]);
  const listed = await getJson('/api/thoughts');
  assert.equal(listed.length, before.length + 2);
  assert.deepEqual(listed.slice(0, 2).map((t) => [t.id, t.own]), [[added.id, true], [first.id, true]]);
});

test('adding a thought refuses empty, too long and repeated lines with a message', async () => {
  const library = await getJson('/api/thoughts');
  for (const text of ['  ', 'x'.repeat(221), library.at(-1).text, undefined]) {
    const res = await post('/api/thoughts', { text });
    assert.equal(res.status, 400, String(text));
    assert.equal(typeof JSON.parse(res.text).error, 'string');
  }
});

test('only their own thoughts can be deleted', async () => {
  const mine = JSON.parse((await post('/api/thoughts', { text: 'Delete me later.' })).text);
  const library = (await getJson('/api/thoughts')).find((t) => !t.own);
  assert.equal((await remove(`/api/thoughts/${library.id}`)).status, 403);
  assert.equal((await remove(`/api/thoughts/${mine.id}`, { Origin: 'http://evil.test' })).status, 403);
  assert.equal((await remove(`/api/thoughts/${mine.id}`)).status, 200);
  assert.equal((await remove(`/api/thoughts/${mine.id}`)).status, 404);
  const listed = await getJson('/api/thoughts');
  assert.ok(!listed.some((t) => t.id === mine.id));
  assert.ok(listed.some((t) => t.id === library.id));
});

test('a built-in thought can be hidden and restored, and only a built-in one', async () => {
  const builtIn = (await getJson('/api/thoughts')).find((t) => !t.own);
  const hiddenOf = async (id) => (await getJson('/api/thoughts')).find((t) => t.id === id).hidden;
  assert.equal(await hiddenOf(builtIn.id), false);
  assert.equal((await post(`/api/thoughts/${builtIn.id}/hide`, {})).status, 200);
  assert.equal(await hiddenOf(builtIn.id), true);
  assert.equal((await post(`/api/thoughts/${builtIn.id}/restore`, {})).status, 200);
  assert.equal(await hiddenOf(builtIn.id), false);
  const mine = JSON.parse((await post('/api/thoughts', { text: 'Not one to hide.' })).text);
  for (const id of [mine.id, 'no-such-line']) assert.equal((await post(`/api/thoughts/${id}/hide`, {})).status, 404, id);
  const foreign = await request('POST', `/api/thoughts/${builtIn.id}/hide`, { headers: { ...sameOriginHeaders(), Origin: 'http://evil.test' }, body: '{}' });
  assert.equal(foreign.status, 403);
  assert.equal(await hiddenOf(builtIn.id), false);
});

test('the last Test tonight results are stored with their time and read back', async () => {
  assert.equal(await getJson('/api/checks/last'), null);
  const results = [{ id: 'songs', state: 'pass', detail: '5 songs' }, { id: 'sound', state: 'fail', detail: 'Not heard' }, { id: 'sleep', state: 'todo' }];
  assert.equal((await putLast({ results })).status, 200);
  const last = await getJson('/api/checks/last');
  assert.deepEqual(last.results, results);
  assert.ok(Math.abs(Date.parse(last.at) - Date.now()) < 5000);
});

test('stored Test tonight results must be a short list of known states', async () => {
  const bad = [{}, { results: 'x' }, { results: [{ id: 'songs', state: 'great' }] }, { results: [{ id: 5, state: 'pass' }] }, { results: Array(41).fill({ id: 'a', state: 'pass' }) },
    { results: [{ id: 'songs', state: 'pass', detail: 5 }] }];
  for (const body of bad) assert.equal((await putLast(body)).status, 400, JSON.stringify(body).slice(0, 60));
});

test('a long result line is cut to 200 characters rather than losing the whole run', async () => {
  const res = await putLast({ results: [{ id: 'volume', state: 'fail', detail: 'y'.repeat(250) }, { id: 'songs', state: 'pass', detail: '5 songs' }] });
  assert.equal(res.status, 200);
  const last = await getJson('/api/checks/last');
  assert.equal(last.results[0].detail, 'y'.repeat(200));
  assert.equal(last.results[1].detail, '5 songs');
});

test('a pass names its session, so a page left over from another one cannot pass this one', async () => {
  await alarm.stop(STOP_PHRASE);
  await alarm.start('morning');
  for (const body of [{}, { startedAt: '2026-12-03T06:00:00.000Z' }]) {
    assert.equal((await post('/api/alarm/pass', body)).status, 409, JSON.stringify(body));
  }
  assert.equal(alarm.current().phase, 'ringing');
  const passed = await post('/api/alarm/pass', { startedAt: alarm.current().startedAt, upAt: null, tasks: [] });
  assert.equal(JSON.parse(passed.text).phase, 'passed');
  await alarm.stop(STOP_PHRASE);
});

test('Esc ends only the rehearsal the page belongs to; a real alarm keeps its stop phrase', async () => {
  await alarm.start('morning');
  assert.equal((await post('/api/alarm/rehearse/end', { startedAt: alarm.current().startedAt })).status, 409);
  await alarm.stop(STOP_PHRASE);
  await alarm.start('rehearsal', { ringsAt: new Date(Date.now() + 10_000).toISOString() });
  assert.equal((await post('/api/alarm/rehearse/end', { startedAt: '2026-12-03T06:00:00.000Z' })).status, 409);
  const ended = await post('/api/alarm/rehearse/end', { startedAt: alarm.current().startedAt });
  assert.equal(ended.status, 200);
  assert.equal(JSON.parse(ended.text).phase, 'stopped');
  const foreign = await request('POST', '/api/alarm/rehearse/end', { headers: { Host: `127.0.0.1:${port}`, Origin: 'http://evil.test', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(foreign.status, 403);
});
