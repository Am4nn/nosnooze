import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-checks-'));
process.env.DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));
const { createRoutes } = await import('../server/main.js');
const { liveChecks, runChecks } = await import('../server/checks.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

const MIN = 60_000;
// A test started this long ago, with its timer as far ahead.
const sleepRun = (startedMsAgo, taskInMs) => ({ startedAt: new Date(Date.now() - startedMsAgo), taskAt: new Date(Date.now() + taskInMs) });
const enteredSleep = (at) => `<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>42</EventID><TimeCreated SystemTime='${at.toISOString()}'/></System></Event>`;

function setup({ session = { phase: 'idle' }, failure = null, test = sleepRun(0, 2 * MIN), powerLog = async () => '' } = {}) {
  const failing = async () => { if (failure) throw failure; };
  const calls = [];
  store.remove('volume-restore');
  const system = {
    readVolume: async () => { calls.push('readVolume'); return '0.12 True Speakers (Realtek)'; },
    prepareAudio: async () => { await failing(); calls.push('prepareAudio'); },
    restoreVolume: async (kept) => { calls.push(['restoreVolume', kept]); },
    lamp: async (on) => { if (failure) throw failure; calls.push(['lamp', on]); },
    sleepTest: async () => { if (failure) throw failure; calls.push('sleepTest'); return test; },
    readPowerLog: async (since) => { calls.push(['readPowerLog', since]); return powerLog(); },
    screenOn: async () => { await failing(); calls.push('screenOn'); },
  };
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system, volume: createVolumeKeeper({ system, store }), collectChecks: async () => [{ id: 'songs', ok: true, detail: '1 song' }] });
  return { routes, calls };
}

const startSleep = (routes) => routes.get('POST /api/checks/sleep-test')({}, {});
const sleepResult = (routes) => routes.get('GET /api/checks/sleep-test')({}, undefined);

test('GET /api/checks returns the check results', async () => {
  const { routes } = setup();
  assert.deepEqual(await routes.get('GET /api/checks')(), { status: 200, json: [{ id: 'songs', ok: true, detail: '1 song' }] });
});

test('the sound test keeps their level, sets the alarm volume, and puts their level back once it is over', async () => {
  const { routes, calls } = setup();
  assert.equal((await routes.get('POST /api/checks/sound')({}, {})).status, 200);
  assert.deepEqual(calls, ['readVolume', 'prepareAudio']);
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
  assert.deepEqual(await routes.get('POST /api/checks/sound/done')({}, {}), { status: 200, json: {} });
  assert.deepEqual(calls.at(-1), ['restoreVolume', { level: 0.12, muted: true }]);
  assert.equal(store.read('volume-restore', null), null);
});

test('a sound test that failed to set the alarm volume still puts their level back when it is over', async () => {
  const { routes, calls } = setup({ failure: new Error('no audio device') });
  assert.equal((await routes.get('POST /api/checks/sound')({}, {})).status, 502);
  await routes.get('POST /api/checks/sound/done')({}, {});
  assert.deepEqual(calls.at(-1), ['restoreVolume', { level: 0.12, muted: true }]);
});

test('a sound test that ends while an alarm rings leaves their level for the alarm to put back', async () => {
  const { routes, calls } = setup({ session: { phase: 'ringing', kind: 'morning' } });
  store.write('volume-restore', { level: 0.12, muted: true });
  assert.deepEqual(await routes.get('POST /api/checks/sound/done')({}, {}), { status: 200, json: {} });
  assert.deepEqual(calls, []);
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
});

test('POST /api/checks/lamp validates the body and needs a configured port', async () => {
  const { routes, calls } = setup();
  const route = routes.get('POST /api/checks/lamp');
  store.write('settings', { ...defaultSettings(), lampPort: 'COM5' });
  assert.equal((await route({}, { on: 'yes' })).status, 400);
  assert.equal((await route({}, undefined)).status, 400);
  assert.equal((await route({}, { on: false })).status, 200);
  assert.deepEqual(calls, [['lamp', false]]);
  store.write('settings', { ...defaultSettings(), lampPort: null });
  assert.equal((await route({}, { on: true })).status, 400);
  assert.equal(calls.length, 1);
});

test('POST /api/checks/lamp reports a relay failure as 502', async () => {
  const { routes } = setup({ failure: new Error('port busy') });
  store.write('settings', { ...defaultSettings(), lampPort: 'COM5' });
  assert.deepEqual(await routes.get('POST /api/checks/lamp')({}, { on: true }), { status: 502, json: { error: 'port busy' } });
});

test('POST /api/checks/sleep-test runs the sleep test, but never during an alarm', async () => {
  const idle = setup();
  assert.equal((await idle.routes.get('POST /api/checks/sleep-test')({}, {})).status, 200);
  assert.deepEqual(idle.calls, ['sleepTest']);
  const ringing = setup({ session: { phase: 'ringing', kind: 'morning' } });
  assert.equal((await ringing.routes.get('POST /api/checks/sleep-test')({}, {})).status, 409);
  assert.deepEqual(ringing.calls, []);
});

test('POST /api/checks/sleep-test reports a failure as 502 without sleeping', async () => {
  const { routes } = setup({ failure: new Error('schtasks failed') });
  assert.equal((await routes.get('POST /api/checks/sleep-test')({}, {})).status, 502);
});

test("GET /api/checks/sleep-test judges the test from Windows' log since it started", async () => {
  const test = sleepRun(MIN + 1000, MIN);
  const { routes, calls } = setup({ test });
  assert.equal((await sleepResult(routes)).status, 409);
  await startSleep(routes);
  assert.deepEqual(await sleepResult(routes), { status: 200, json: { state: 'fail', detail: "Didn't sleep" } });
  assert.deepEqual(calls.at(-1), ['readPowerLog', test.startedAt]);
});

test('GET /api/checks/sleep-test says waiting while the start is still under way', async () => {
  let release;
  const { routes } = setup({ test: new Promise((resolve) => (release = resolve)) });
  const starting = startSleep(routes);
  assert.deepEqual(await sleepResult(routes), { status: 200, json: { state: 'waiting' } });
  release(sleepRun(0, 2 * MIN));
  assert.equal((await starting).status, 200);
});

test('GET /api/checks/sleep-test is 502 when the log cannot be read or does not say, so the page judges by its clock', async () => {
  const unread = setup({ powerLog: async () => { throw new Error('wevtutil failed'); } });
  await startSleep(unread.routes);
  assert.deepEqual(await sleepResult(unread.routes), { status: 502, json: { error: 'wevtutil failed' } });
  const silent = setup({ test: sleepRun(6 * MIN, -3 * MIN), powerLog: async () => enteredSleep(new Date(Date.now() - 5 * MIN)) });
  await startSleep(silent.routes);
  assert.equal((await sleepResult(silent.routes)).status, 502);
});

test('a start that is refused or fails forgets the test before it, so its result is never read as this one', async () => {
  let session = { phase: 'idle' };
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system: { sleepTest: async () => sleepRun(0, 2 * MIN), readPowerLog: async () => '' } });
  await startSleep(routes);
  assert.equal((await sleepResult(routes)).status, 200);
  session = { phase: 'ringing', kind: 'morning' };
  assert.equal((await startSleep(routes)).status, 409);
  assert.equal((await sleepResult(routes)).status, 409);
  const failing = setup({ failure: new Error('could not sleep') });
  await startSleep(failing.routes);
  assert.equal((await sleepResult(failing.routes)).status, 409);
});

test('POST /api/checks/screen turns the screen on 10 seconds after it is asked, once they have switched it off', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { routes, calls } = setup();
  const answer = routes.get('POST /api/checks/screen')({}, {});
  t.mock.timers.tick(9999);
  await Promise.resolve();
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(await answer, { status: 200, json: {} });
  assert.deepEqual(calls, ['screenOn']);
});

test('POST /api/checks/screen reports a helper failure as 502', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { routes } = setup({ failure: new Error('input blocked') });
  const answer = routes.get('POST /api/checks/screen')({}, {});
  t.mock.timers.tick(10_000);
  assert.deepEqual(await answer, { status: 502, json: { error: 'input blocked' } });
});

test('POST /api/checks/sound reports a helper failure as 502', async () => {
  const { routes } = setup({ failure: new Error('no audio device') });
  assert.deepEqual(await routes.get('POST /api/checks/sound')({}, {}), { status: 502, json: { error: 'no audio device' } });
});

test('the live GET /api/checks still returns every row with corrupt settings, armed file and no lock', async () => {
  const { dataDir } = store;
  writeFileSync(join(dataDir(), 'settings.json'), '{oops');
  writeFileSync(join(dataDir(), 'armed.json'), '{oops');
  const system = { readVolume: async () => '0.50 False Speakers' };
  const routes = createRoutes({}, {}, {}, undefined, {
    system,
    collectChecks: () => runChecks(liveChecks({ system, loadSettings: () => store.read('settings', defaultSettings()), loadArmed: () => store.read('armed', null) })),
  });
  const { json } = await routes.get('GET /api/checks')();
  assert.equal(json.length, 10);
  assert.equal(json.find((c) => c.id === 'nextAlarm').ok, false);
  assert.equal(json.find((c) => c.id === 'vision').ok, false);
});

test('GET /api/lamp/ports lists the serial ports the helper finds', async () => {
  const listing = (listPorts) => createRoutes({ current: () => null }, {}, {}, undefined, { system: { listPorts } }).get('GET /api/lamp/ports')();
  assert.deepEqual(await listing(async () => ['COM3', 'COM10']), { status: 200, json: { ports: ['COM3', 'COM10'] } });
  assert.deepEqual(await listing(async () => { throw new Error('helper missing'); }), { status: 502, json: { error: 'helper missing' } });
});
