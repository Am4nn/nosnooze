import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-mornings-'));
process.env.DATA_DIR = dataDir;
const store = await import('../server/store.js');
const { AlarmController, STOP_PHRASE } = await import('../server/alarm.js');
const { readMornings } = await import('../server/mornings.js');
const { defaultSettings } = await import('../server/schedule.js');

const MIN = 60_000;
// Local time, so the record's date is the same in any time zone.
const RING = new Date(2026, 11, 3, 6, 30).getTime();
let time;
const nothing = async () => {};
const system = { screenOn: nothing, openAlarmPage: nothing, keepAwake: () => {}, backupSound: () => {}, keepDisplayOn: () => {}, lamp: nothing };
const volume = { keep: nothing, raise: nothing, restore: nothing };
const build = () => new AlarmController({ system, store, clock: { now: () => new Date(time) }, vision: { warm: () => {}, release: () => {} }, volume });
const iso = (ms) => new Date(ms).toISOString();
const file = () => join(dataDir, 'mornings.jsonl');
const TASKS = [{ type: 'washroom', ms: 214_200 }, { type: 'drink', ms: 9100 }];

beforeEach(() => {
  time = RING;
  for (const name of ['session.json', 'settings.json', 'mornings.jsonl']) rmSync(join(dataDir, name), { force: true });
});

after(() => rmSync(dataDir, { recursive: true, force: true }));

// Up two minutes after the ring, the tasks done five minutes later.
async function passMorning(alarm) {
  time += 7 * MIN;
  await alarm.pass({ upAt: iso(RING + 2 * MIN), tasks: TASKS });
}

async function startRecheck(alarm) {
  time += 30 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'recheck');
}

test('a morning is recorded once its re-check passes, with when they stood, finished and how each task went', async () => {
  const alarm = build();
  await alarm.start('morning');
  await passMorning(alarm);
  await startRecheck(alarm);
  assert.deepEqual(readMornings(), []);
  time += MIN;
  await alarm.pass({ upAt: null, tasks: [] });
  assert.deepEqual(readMornings(), [{
    date: '2026-12-03', kind: 'morning', ringAt: iso(RING), upAt: iso(RING + 2 * MIN), doneAt: iso(RING + 7 * MIN), tasks: TASKS, recheck: 'up', plan: '', good: true,
  }]);
});

// Up nine minutes after the ring is a good morning, though thirteen after the warm-up began.
test('a morning that warmed up is recorded from its ring, and dated by it across midnight', async () => {
  const ring = new Date(2026, 11, 3, 0, 2).getTime();
  time = ring - 4 * MIN;
  const alarm = build();
  await alarm.start('morning', { ringsAt: iso(ring) });
  time = ring + 9 * MIN;
  await alarm.pass({ upAt: iso(time), tasks: TASKS });
  await alarm.stop(STOP_PHRASE);
  const [record] = readMornings();
  assert.equal(record.date, '2026-12-03');
  assert.equal(record.ringAt, iso(ring));
  assert.equal(record.good, true);
});

test('a re-check that gave up is recorded as such, and the morning still counts as good', async () => {
  const alarm = build();
  await alarm.start('morning');
  await passMorning(alarm);
  await startRecheck(alarm);
  time += 10 * MIN;
  await alarm.tick();
  const [record] = readMornings();
  assert.equal(record.recheck, 'gaveUp');
  assert.equal(record.good, true);
});

test('a re-check the laptop slept through, or a wait stopped with the phrase, ends the record there', async () => {
  for (const [end, recheck] of [[async (alarm) => {
    time += 3 * 60 * MIN;
    await alarm.tick();
  }, 'gaveUp'], [(alarm) => alarm.stop(STOP_PHRASE), 'stopped']]) {
    rmSync(file(), { force: true });
    rmSync(join(dataDir, 'session.json'), { force: true });
    time = RING;
    const alarm = build();
    await alarm.start('morning');
    await passMorning(alarm);
    await end(alarm);
    assert.deepEqual(readMornings().map((r) => [r.recheck, r.doneAt]), [[recheck, iso(RING + 7 * MIN)]]);
  }
});

test('a morning stopped with the phrase is recorded with no stand, no finish and no re-check, and is not good', async () => {
  const alarm = build();
  await alarm.start('morning');
  time += 4 * MIN;
  await alarm.stop(STOP_PHRASE);
  assert.deepEqual(readMornings(), [{
    date: '2026-12-03', kind: 'morning', ringAt: iso(RING), upAt: null, doneAt: null, tasks: [], recheck: 'none', plan: '', good: false,
  }]);
});

test('a morning passed by typing the phrase, never seen standing, is recorded but not good', async () => {
  const alarm = build();
  await alarm.start('morning');
  time += 3 * MIN;
  await alarm.pass({ upAt: null, tasks: [] });
  await alarm.stop(STOP_PHRASE);
  const [record] = readMornings();
  assert.deepEqual([record.upAt, record.doneAt, record.good], [null, iso(RING + 3 * MIN), false]);
});

test('an early check-in is recorded as early, from when it started', async () => {
  const alarm = build();
  await alarm.start('early', { alarmAt: iso(RING + 30 * MIN) });
  await passMorning(alarm);
  await startRecheck(alarm);
  await alarm.pass({ upAt: null, tasks: [] });
  const [record] = readMornings();
  assert.deepEqual([record.kind, record.ringAt, record.good], ['early', iso(RING), true]);
});

test('a rehearsal and its re-check record nothing, however they end', async () => {
  for (const end of [(alarm) => alarm.pass({ upAt: null, tasks: [] }), (alarm) => alarm.stop(STOP_PHRASE)]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    const alarm = build();
    await alarm.start('rehearsal', { ringsAt: iso(time + 10_000) });
    await alarm.pass({ upAt: iso(time + 20_000), tasks: TASKS });
    time += MIN;
    await alarm.tick();
    assert.equal(alarm.current().kind, 'recheck');
    await end(alarm);
    const stopped = build();
    await stopped.start('rehearsal', { ringsAt: iso(time + 10_000) });
    await stopped.endRehearsal(stopped.current().startedAt);
  }
  assert.deepEqual(readMornings(), []);
});

const PLAN = 'Kettle on, then stretch';
const writePlan = (on) => store.write('settings', { ...defaultSettings(), extras: { ...defaultSettings().extras, plan: on }, plan: PLAN });

test('a real morning uses its plan up as it passes: Settings no longer has it and the record keeps it', async () => {
  for (const on of [false, true]) {
    rmSync(file(), { force: true });
    rmSync(join(dataDir, 'session.json'), { force: true });
    writePlan(on);
    const alarm = build();
    await alarm.start('morning');
    time += MIN;
    assert.equal(store.read('settings').plan, PLAN);
    await passMorning(alarm);
    assert.equal(store.read('settings').plan, on ? '' : PLAN);
    await alarm.stop(STOP_PHRASE);
    assert.equal(readMornings()[0].plan, on ? PLAN : '');
  }
});

test('a rehearsal, or a morning stopped before it passed, leaves the plan for the next morning', async () => {
  writePlan(true);
  const rehearsal = build();
  await rehearsal.start('rehearsal', { ringsAt: iso(time + 10_000) });
  await rehearsal.pass({ upAt: null, tasks: [] });
  await rehearsal.stop(STOP_PHRASE);
  rmSync(join(dataDir, 'session.json'));
  const stopped = build();
  await stopped.start('morning');
  await stopped.stop(STOP_PHRASE);
  assert.equal(store.read('settings').plan, PLAN);
  assert.equal(readMornings()[0].plan, '');
});

test('the mornings are read newest first, the last 400 only, and a damaged line is skipped', () => {
  const line = (i) => JSON.stringify({ date: `day ${i}`, ringAt: iso(RING + i * MIN) });
  writeFileSync(file(), `${line(0)}\n{"date":"2026-\n${Array.from({ length: 401 }, (_, i) => line(i + 1)).join('\n')}\n`);
  const mornings = readMornings();
  assert.equal(mornings.length, 400);
  assert.deepEqual([mornings[0].date, mornings.at(-1).date], ['day 401', 'day 2']);
  writeFileSync(file(), `${line(1)}\nnot json\n\n${line(2)}\n`);
  assert.deepEqual(readMornings().map((m) => m.date), ['day 2', 'day 1']);
});
