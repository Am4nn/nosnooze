import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'alarm-routes-'));
process.env.DATA_DIR = dataDir;
const store = await import('../server/store.js');
const { createRoutes } = await import('../server/main.js');
const { defaultSettings, nextAlarm } = await import('../server/schedule.js');

const MIN = 60_000;
let session;
let started;
const alarm = {
  current: () => session,
  start: async (kind, details) => {
    started.push({ kind, ...details });
    session = { kind, phase: 'ringing', ...details };
    return session;
  },
};
const routes = createRoutes(alarm, {}, {}, undefined, { system: {}, collectChecks: async () => [] });
const call = (key, body) => routes.get(key)({}, body);
const armIn = (ms) => {
  const at = new Date(Date.now() + ms).toISOString();
  store.write('armed', { at });
  return at;
};

beforeEach(() => {
  session = null;
  started = [];
  rmSync(join(dataDir, 'armed.json'), { force: true });
});

after(() => rmSync(dataDir, { recursive: true, force: true }));

test("GET /api/alarm/early offers I'm up in the hour before the alarm, until the alarm time", async () => {
  const at = armIn(30 * MIN);
  assert.deepEqual(await call('GET /api/alarm/early'), { status: 200, json: { available: true, until: at } });
  armIn(61 * MIN);
  assert.deepEqual((await call('GET /api/alarm/early')).json, { available: false, until: null });
  rmSync(join(dataDir, 'armed.json'));
  assert.deepEqual((await call('GET /api/alarm/early')).json, { available: false, until: null });
});

test('POST /api/alarm/early starts an early check-in that stands in for the armed alarm', async () => {
  const at = armIn(30 * MIN);
  const res = await call('POST /api/alarm/early', {});
  assert.equal(res.status, 200);
  assert.deepEqual(started, [{ kind: 'early', alarmAt: at }]);
  assert.deepEqual(res.json, session);
  assert.equal(store.read('armed').at, at);
});

test('POST /api/alarm/early refuses with 409 and says why', async () => {
  armIn(2 * 60 * MIN);
  assert.deepEqual(await call('POST /api/alarm/early', {}), { status: 409, json: { error: 'Only in the hour before the alarm.' } });
  armIn(-MIN);
  assert.deepEqual(await call('POST /api/alarm/early', {}), { status: 409, json: { error: 'The alarm is already due.' } });
  armIn(30 * MIN);
  session = { kind: 'morning', phase: 'ringing' };
  assert.deepEqual(await call('POST /api/alarm/early', {}), { status: 409, json: { error: 'An alarm is already running.' } });
  assert.deepEqual(started, []);
});

test('GET /api/next names the armed alarm, so one an early check-in took the place of is not shown again', async () => {
  const at = new Date(2030, 0, 2, 6, 30).toISOString();
  store.write('armed', { at });
  assert.deepEqual((await call('GET /api/next')).json, { at });
  rmSync(join(dataDir, 'armed.json'));
  assert.deepEqual((await call('GET /api/next')).json, { at: nextAlarm(defaultSettings(), new Date()).toISOString() });
});

test('GET /api/alarm/rehearse says whether a rehearsal can start, and why not', async () => {
  assert.deepEqual(await call('GET /api/alarm/rehearse'), { status: 200, json: { available: true, reason: null } });
  armIn(5 * MIN);
  assert.deepEqual((await call('GET /api/alarm/rehearse')).json, { available: false, reason: 'The alarm rings in under 10 minutes.' });
  armIn(60 * MIN);
  session = { kind: 'morning', phase: 'ringing' };
  assert.deepEqual((await call('GET /api/alarm/rehearse')).json, { available: false, reason: 'An alarm is already running.' });
});

test('POST /api/alarm/rehearse starts a rehearsal that rings once its countdown is over, and leaves the armed alarm alone', async () => {
  const at = armIn(60 * MIN);
  for (const countdownSec of [10, 30, 60]) {
    session = null;
    started = [];
    const before = Date.now();
    const res = await call('POST /api/alarm/rehearse', { countdownSec });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, session);
    assert.equal(started[0].kind, 'rehearsal');
    const ringsIn = Date.parse(started[0].ringsAt) - before;
    assert.ok(ringsIn >= countdownSec * 1000 && ringsIn < countdownSec * 1000 + 1000, String(ringsIn));
  }
  assert.equal(store.read('armed').at, at);
});

test('POST /api/alarm/rehearse takes only a 10, 30 or 60 s countdown, and refuses with 409 when it cannot start', async () => {
  for (const body of [{}, { countdownSec: 5 }, { countdownSec: '30' }, undefined]) {
    assert.equal((await call('POST /api/alarm/rehearse', body)).status, 400, JSON.stringify(body));
  }
  armIn(5 * MIN);
  assert.deepEqual(await call('POST /api/alarm/rehearse', { countdownSec: 30 }), { status: 409, json: { error: 'The alarm rings in under 10 minutes.' } });
  rmSync(join(dataDir, 'armed.json'));
  session = { kind: 'morning', phase: 'passed', recheckDueAt: new Date().toISOString() };
  assert.deepEqual(await call('POST /api/alarm/rehearse', { countdownSec: 30 }), { status: 409, json: { error: 'An alarm is already running.' } });
  assert.deepEqual(started, []);
});

test('a rehearsal and its re-check leave the skip notes, the trips and the room map as they were', async () => {
  const room = { bed: null, bedDetected: null, doors: null, washroom: null, moved: true, source: 'auto' };
  for (const rehearsal of [{ kind: 'rehearsal', phase: 'ringing' }, { kind: 'recheck', phase: 'ringing', rehearsal: true }]) {
    session = rehearsal;
    assert.equal((await call('POST /api/routine/skipped', { step: 'drink' })).status, 409);
    assert.equal((await call('POST /api/room/trips', { exit: null, back: null })).status, 409);
    assert.equal((await call('PUT /api/room', room)).status, 409);
  }
  for (const name of ['skipped-steps', 'room-stats', 'room']) assert.equal(store.read(name, null), null, name);
  session = { kind: 'morning', phase: 'ringing' };
  assert.equal((await call('POST /api/routine/skipped', { step: 'drink' })).status, 200);
  assert.equal((await call('POST /api/room/trips', { exit: null, back: null })).status, 200);
  assert.equal((await call('PUT /api/room', room)).status, 200);
});
