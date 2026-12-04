import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
let passes;
let beats;
const alarm = {
  current: () => session,
  heartbeat: (hidden, details) => beats.push({ hidden, ...details }),
  start: async (kind, details) => {
    started.push({ kind, ...details });
    session = { kind, phase: 'ringing', ...details };
    return session;
  },
  pass: async (details) => {
    passes.push(details);
    return session;
  },
  escalate: async () => {
    if (session.kind !== 'recheck') throw new Error('Only a ringing re-check goes full screen.');
    session = { ...session, escalatedAt: '2026-12-03T07:01:00.000Z' };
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
  passes = [];
  beats = [];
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
  const room = { bed: null, bedDetected: null, doors: null, washroom: null, moved: true, source: 'auto', checkedAt: null };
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

test('POST /api/alarm/pass takes when they first stood and how long each task took, and refuses anything else', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  const body = { startedAt: session.startedAt, upAt: '2026-12-03T06:32:10.000Z', tasks: [{ type: 'drink', ms: 3100 }] };
  const bad = [{ upAt: 'soon' }, { upAt: '2026-12-03' }, { upAt: undefined }, { tasks: undefined }, { tasks: [{ type: 'drink' }] }, { tasks: [{ type: 5, ms: 1 }] },
    { tasks: [{ type: 'drink', ms: -1 }] }, { tasks: [null] }, { tasks: Array(13).fill({ type: 'drink', ms: 1 }) }];
  for (const change of bad) assert.equal((await call('POST /api/alarm/pass', { ...body, ...change })).status, 400, JSON.stringify(change));
  assert.deepEqual(passes, []);
  assert.equal((await call('POST /api/alarm/pass', { ...body, upAt: null, tasks: [] })).status, 200);
  assert.equal((await call('POST /api/alarm/pass', { ...body, tasks: [{ type: 'drink', ms: 3100, extra: 'kept out' }] })).status, 200);
  assert.deepEqual(passes, [{ upAt: null, tasks: [] }, { upAt: body.upAt, tasks: body.tasks }]);
});

test('POST /api/alarm/heartbeat hands the alarm the session the page names and how far its routine got', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  const progress = { steps: [{ type: 'drink' }], index: 0 };
  assert.deepEqual(await call('POST /api/alarm/heartbeat', { hidden: false, startedAt: session.startedAt, progress }), { status: 200, json: session });
  await call('POST /api/alarm/heartbeat', undefined);
  assert.deepEqual(beats, [{ hidden: false, startedAt: session.startedAt, progress }, { hidden: false, startedAt: undefined, progress: undefined }]);
});

test('POST /api/alarm/escalate takes only the ringing session that the page names, and says why it refuses', async () => {
  session = { kind: 'morning', phase: 'ringing', startedAt: '2026-12-03T06:30:00.000Z' };
  assert.deepEqual(await call('POST /api/alarm/escalate', { startedAt: session.startedAt }), { status: 409, json: { error: 'Only a ringing re-check goes full screen.' } });
  session = { kind: 'recheck', phase: 'ringing', startedAt: '2026-12-03T07:00:00.000Z' };
  for (const body of [undefined, {}, { startedAt: '2026-12-03T06:30:00.000Z' }]) assert.deepEqual(await call('POST /api/alarm/escalate', body), { status: 409, json: { error: 'That alarm is over.' } });
  assert.equal(session.escalatedAt, undefined);
  const res = await call('POST /api/alarm/escalate', { startedAt: session.startedAt });
  assert.equal(res.status, 200);
  assert.equal(res.json.escalatedAt, '2026-12-03T07:01:00.000Z');
});

test('GET /api/mornings lists the recorded mornings, newest first', async () => {
  rmSync(join(dataDir, 'mornings.jsonl'), { force: true });
  assert.deepEqual(await call('GET /api/mornings'), { status: 200, json: { mornings: [] } });
  writeFileSync(join(dataDir, 'mornings.jsonl'), '{"date":"2026-12-02"}\n{"date":"2026-12-03"}\n');
  assert.deepEqual((await call('GET /api/mornings')).json, { mornings: [{ date: '2026-12-03' }, { date: '2026-12-02' }] });
});

test('GET /api/plan gives the plan only while Plan when you stand is on and one is written', async () => {
  const save = (on, plan) => store.write('settings', { ...defaultSettings(), extras: { ...defaultSettings().extras, plan: on }, plan });
  save(false, 'Kettle on, then stretch');
  assert.deepEqual(await call('GET /api/plan'), { status: 200, json: { plan: null } });
  save(true, '');
  assert.deepEqual((await call('GET /api/plan')).json, { plan: null });
  save(true, 'Kettle on, then stretch');
  assert.deepEqual((await call('GET /api/plan')).json, { plan: 'Kettle on, then stretch' });
  const { extras, plan, ...older } = defaultSettings();
  store.write('settings', older);
  assert.deepEqual((await call('GET /api/plan')).json, { plan: null });
  rmSync(join(dataDir, 'settings.json'));
});
