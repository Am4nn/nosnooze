import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'nosnooze-checks-'));
const { createRoutes } = await import('../server/main.js');
const { liveChecks, runChecks } = await import('../server/checks.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');

function setup({ session = { phase: 'idle' }, failure = null } = {}) {
  const failing = async () => { if (failure) throw failure; };
  const calls = [];
  const system = {
    prepareAudio: async () => { await failing(); calls.push('prepareAudio'); },
    lamp: async (on) => { if (failure) throw failure; calls.push(['lamp', on]); },
    sleepTest: async () => { if (failure) throw failure; calls.push('sleepTest'); },
  };
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system, collectChecks: async () => [{ id: 'songs', ok: true, detail: '1 song' }] });
  return { routes, calls };
}

test('GET /api/checks returns the check results', async () => {
  const { routes } = setup();
  assert.deepEqual(await routes.get('GET /api/checks')(), { status: 200, json: [{ id: 'songs', ok: true, detail: '1 song' }] });
});

test('POST /api/checks/sound sets the alarm volume', async () => {
  const { routes, calls } = setup();
  assert.equal((await routes.get('POST /api/checks/sound')({}, {})).status, 200);
  assert.deepEqual(calls, ['prepareAudio']);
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
