import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-arming-'));
process.env.DATA_DIR = dataDir;
const store = await import('../server/store.js');
const { Arming, earlyRefusal, rehearsalRefusal } = await import('../server/arming.js');
const { defaultSettings } = await import('../server/schedule.js');

const MIN = 60_000;
const HOUR = 60 * MIN;
const ALARM = new Date(2026, 11, 3, 6, 30);
let time;
let started;
// The ring time each start was given, or null for one that rings as it starts.
let rings;
let synced;
let planAsks;
let syncFails;
let awake;
let session;
let startHangs;
let startFails;
const alarm = {
  current: () => session,
  // Like the real controller, a start takes keep-awake before it does anything slow.
  start: (kind, details) => {
    started.push(kind);
    rings.push(details?.ringsAt ?? null);
    session = { phase: 'ringing' };
    system.keepAwake(true);
    if (startFails) return Promise.reject(new Error('start failed'));
    return startHangs ? new Promise(() => {}) : Promise.resolve();
  },
};
const system = {
  keepAwake: (on) => awake.push(on),
  syncTasks: async (at, reminderTime, asksForPlan) => {
    synced.push([at, reminderTime]);
    planAsks.push(asksForPlan);
    if (syncFails) throw new Error('schtasks failed');
  },
};
let warmed;
let released;
const vision = { warm: () => (warmed += 1), release: () => (released += 1) };
const build = () => new Arming({ store, alarm, system, vision, clock: { now: () => new Date(time) } });
const at = (date) => date.getTime();

beforeEach(() => {
  time = at(ALARM) - 8 * HOUR;
  started = [];
  rings = [];
  synced = [];
  planAsks = [];
  syncFails = false;
  awake = [];
  warmed = 0;
  released = 0;
  session = null;
  startHangs = false;
  startFails = false;
  rmSync(join(dataDir, 'armed.json'), { force: true });
  rmSync(join(dataDir, 'settings.json'), { force: true });
});

afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

test('rearm records the next alarm and registers the wake task for it', async () => {
  await build().rearm();
  assert.equal(store.read('armed').at, ALARM.toISOString());
  assert.deepEqual(synced, [[ALARM, '23:30']]);
});

const withBedtime = (changes = {}) => ({ ...defaultSettings(), extras: { ...defaultSettings().extras, bedtime: true }, ...changes });

test('with bedtime from wake time on, the reminder is registered 8 h 15 min before the ring, wherever arming happens', async () => {
  store.write('settings', withBedtime());
  const arming = build();
  await arming.rearm();
  synced = [];
  await build().boot();
  await arming.skip();
  time = new Date(2026, 11, 4, 6, 30).getTime();
  await build().tick();
  assert.deepEqual(started, ['morning']);
  assert.deepEqual(synced, [[ALARM, '22:15'], [new Date(2026, 11, 4, 6, 30), '22:15'], [new Date(2026, 11, 5, 6, 30), '22:15']]);
});

test('with bedtime from wake time on and no alarm to come, no reminder is registered and nothing throws', async () => {
  store.write('settings', withBedtime({ weekdays: Object.fromEntries(Object.keys(defaultSettings().weekdays).map((day) => [day, null])) }));
  await build().rearm();
  assert.deepEqual(synced, [[null, null]]);
});

test('with bedtime from wake time on and tomorrow skipped, the reminder follows the next ring, not tomorrow\'s', async () => {
  store.write('settings', withBedtime({ override: { date: '2026-12-03', time: null }, weekdays: { ...defaultSettings().weekdays, fri: '09:00' } }));
  await build().rearm();
  assert.deepEqual(synced, [[new Date(2026, 11, 4, 9, 0), '00:45']]);
});

test('settings saved before the morning extras existed still arm with their own reminder time', async () => {
  const { extras, plan, ...older } = defaultSettings();
  store.write('settings', { ...older, reminderTime: '22:40' });
  await build().rearm();
  assert.deepEqual(synced, [[ALARM, '22:40']]);
});

test('rearm keeps the armed time even when the task cannot be registered', async () => {
  syncFails = true;
  await assert.rejects(build().rearm(), /schtasks failed/);
  assert.equal(store.read('armed').at, ALARM.toISOString());
});

test('registrations run one at a time in the order asked, so an older one that fails or ends late never replaces a newer one', async () => {
  let endFirst;
  const registered = [];
  const slowFirst = {
    ...system,
    syncTasks: async (at) => {
      registered.push(`start ${at.getHours()}`);
      if (registered.length === 1) {
        await new Promise((resolve) => (endFirst = resolve));
        throw new Error('schtasks failed');
      }
      registered.push(`done ${at.getHours()}`);
    },
  };
  const arming = new Arming({ store, alarm, system: slowFirst, vision, clock: { now: () => new Date(time) } });
  const first = assert.rejects(arming.rearm(), /schtasks failed/);
  store.write('settings', { ...defaultSettings(), weekdays: { ...defaultSettings().weekdays, thu: '07:15' } });
  const second = arming.rearm();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(registered, ['start 6']);
  endFirst();
  await Promise.all([first, second]);
  assert.deepEqual(registered, ['start 6', 'start 7', 'done 7']);
});

test('the morning starts four minutes before the alarm, set to ring at the alarm time', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 4 * MIN - 1000;
  await arming.tick();
  assert.deepEqual(started, []);
  time = at(ALARM) - 4 * MIN;
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.deepEqual(rings, [ALARM.toISOString()]);
});

test('a server up late into the warm-up starts the morning at once, still set to ring at the alarm time', async () => {
  await build().rearm();
  time = at(ALARM) - 90_000;
  await build().boot();
  assert.deepEqual(started, ['morning']);
  assert.deepEqual(rings, [ALARM.toISOString()]);
});

test('a morning started at or after the alarm time rings at once', async () => {
  for (const late of [0, 30 * MIN]) {
    rmSync(join(dataDir, 'armed.json'), { force: true });
    started = [];
    rings = [];
    time = at(ALARM) - 8 * HOUR;
    await build().rearm();
    time = at(ALARM) + late;
    await build().tick();
    assert.deepEqual(started, ['morning'], String(late));
    assert.deepEqual(rings, [null], String(late));
  }
});

test('the late grace is measured from the alarm time, not from the warm-up', async () => {
  for (const [late, rang] of [[2 * HOUR - 1000, true], [2 * HOUR, false]]) {
    rmSync(join(dataDir, 'armed.json'), { force: true });
    started = [];
    time = at(ALARM) - 8 * HOUR;
    await build().rearm();
    time = at(ALARM) + late;
    await build().tick();
    assert.deepEqual(started, rang ? ['morning'] : [], String(late));
  }
});

test('settings saved one minute before the alarm start a shorter warm-up that still rings at the alarm time', async () => {
  const arming = build();
  time = at(ALARM) - MIN;
  await arming.rearm();
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.deepEqual(rings, [ALARM.toISOString()]);
});

test('the warm-up arms the next day once: later ticks neither register the task again nor start a stopped morning again', async () => {
  const arming = build();
  await arming.rearm();
  synced = [];
  time = at(ALARM) - 4 * MIN;
  await arming.tick();
  time += 5000;
  await arming.tick();
  session = { kind: 'morning', phase: 'stopped' };
  time += 5000;
  await arming.tick();
  const next = new Date(2026, 11, 4, 6, 30);
  assert.equal(store.read('armed').at, next.toISOString());
  assert.deepEqual(synced, [[next, '23:30']]);
  assert.deepEqual(started, ['morning']);
});

test('an early check-in still under way when the warm-up is due keeps its place, and its pass arms the next alarm', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 20 * MIN;
  session = { kind: 'early', phase: 'ringing', alarmAt: ALARM.toISOString(), startedAt: new Date(time).toISOString() };
  time = at(ALARM) - 4 * MIN;
  await arming.tick();
  time += 5000;
  await arming.tick();
  assert.deepEqual(started, []);
  assert.equal(store.read('armed').at, ALARM.toISOString());
  assert.equal(awake.at(-1), true);
  session = { ...session, phase: 'passed', passedAt: new Date(time).toISOString(), recheckDueAt: new Date(time + 30 * MIN).toISOString() };
  await arming.tick();
  time = at(ALARM);
  await arming.tick();
  assert.deepEqual(started, []);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
});

test('an early check-in still under way at the alarm time leaves the alarm to the controller, as without a warm-up', async () => {
  const arming = build();
  await arming.rearm();
  session = { kind: 'early', phase: 'ringing', alarmAt: ALARM.toISOString() };
  time = at(ALARM);
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
});

test('a session that already rang does not ring again for the same alarm time', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM);
  await arming.tick();
  time += MIN;
  await arming.tick();
  await arming.rearm();
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
});

test('a laptop that wakes 30 minutes late still rings', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) + 30 * MIN;
  await arming.tick();
  assert.deepEqual(started, ['morning']);
});

test('a laptop that was off for 3 hours skips the alarm and arms the next one', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) + 3 * HOUR;
  await arming.tick();
  assert.deepEqual(started, []);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
});

test('a server restarted between arming and the alarm time still rings', async () => {
  await build().rearm();
  time = at(ALARM);
  await build().tick();
  assert.deepEqual(started, ['morning']);
});

test('tick arms the next alarm when nothing is armed yet', async () => {
  await build().tick();
  assert.equal(store.read('armed').at, ALARM.toISOString());
});

test('boot registers the stored armed time while it is still ahead', async () => {
  await build().rearm();
  synced = [];
  await build().boot();
  assert.deepEqual(synced, [[ALARM, '23:30']]);
});

test('boot re-arms from the settings when nothing is armed', async () => {
  store.write('armed', { at: null });
  await build().boot();
  assert.equal(store.read('armed').at, ALARM.toISOString());
  assert.deepEqual(synced, [[ALARM, '23:30']]);
});

test('boot skips an armed time more than 2 hours past and arms the next one', async () => {
  await build().rearm();
  time = at(ALARM) + 3 * HOUR;
  await build().boot();
  assert.deepEqual(started, []);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
});

test('boot after a missed alarm within 2 hours still rings', async () => {
  await build().rearm();
  time = at(ALARM) + 40 * MIN;
  await build().boot();
  assert.deepEqual(started, ['morning']);
});

// The vision model loads in the minute before the warm-up opens the page, whose camera models load next.
test('from five minutes before the alarm every tick claims keep-awake, and the vision model is warmed once, before the morning starts', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 6 * MIN;
  await arming.tick();
  assert.deepEqual(awake, []);
  assert.equal(warmed, 0);
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  await arming.tick();
  assert.deepEqual(awake, [true, true]);
  assert.equal(warmed, 1);
  assert.deepEqual(started, []);
});

test('the warming-up session keeps what the wait took, and nothing is released', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  time = at(ALARM) - 4 * MIN;
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.ok(!awake.includes(false));
  assert.equal(released, 0);
  assert.equal(session.phase, 'ringing');
});

test('a skipped alarm releases the wait and a restart in the window picks it up again', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  time = at(ALARM) + 3 * HOUR;
  await arming.tick();
  assert.deepEqual(awake, [true, false]);
  const restarted = build();
  time = new Date(2026, 11, 4, 6, 25).getTime();
  await restarted.tick();
  assert.deepEqual(awake, [true, false, true]);
});

test('a wait that ends without a ring unloads the vision model; one that ends in a ring leaves it to the session', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  store.write('settings', { ...defaultSettings(), override: { date: '2026-12-03', time: '09:00' } });
  await arming.rearm();
  assert.equal(released, 1);
  const ringing = build();
  await ringing.rearm();
  time = new Date(2026, 11, 3, 8, 55).getTime();
  await ringing.tick();
  time = new Date(2026, 11, 3, 8, 56).getTime();
  await ringing.tick();
  assert.deepEqual(started, ['morning']);
  assert.equal(released, 1);
});

test('changing the settings away from the wait releases it unless a session is running', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  store.write('settings', { ...defaultSettings(), override: { date: '2026-12-03', time: '09:00' } });
  await arming.rearm();
  assert.deepEqual(awake, [true, false]);
});

test('an unreadable armed file is read as nothing armed, so boot arms the next alarm again', async () => {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'armed.json'), '{"at": "2026-');
  const original = console.error;
  console.error = () => {};
  try {
    await build().boot();
  } finally {
    console.error = original;
  }
  assert.equal(store.read('armed').at, ALARM.toISOString());
});

test('skipping in the minutes before the alarm arms the next one, re-registers the task and lets the laptop sleep', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  synced = [];
  await arming.skip();
  const next = new Date(2026, 11, 4, 6, 30);
  assert.equal(store.read('armed').at, next.toISOString());
  assert.deepEqual(synced, [[next, '23:30']]);
  assert.deepEqual(awake, [true, false]);
  time = at(ALARM);
  await arming.tick();
  assert.deepEqual(started, []);
});

test('a failing start is never left unhandled, even when the task cannot be registered either', async () => {
  const arming = build();
  await arming.rearm();
  syncFails = true;
  startFails = true;
  time = at(ALARM);
  await assert.rejects(arming.tick());
  assert.deepEqual(started, ['morning']);
});

test('an alarm that is stopped while its start is still pending does not ring again', async () => {
  const arming = build();
  await arming.rearm();
  startHangs = true;
  time = at(ALARM);
  arming.tick();
  await new Promise((resolve) => setImmediate(resolve));
  session = { phase: 'stopped' };
  time += 5000;
  await arming.tick();
  assert.deepEqual(started, ['morning']);
  assert.equal(store.read('armed').at, new Date(2026, 11, 4, 6, 30).toISOString());
  assert.equal(synced.at(-1)[0].getTime(), new Date(2026, 11, 4, 6, 30).getTime());
});

test("I'm up is offered only in the hour before the armed alarm, and only while nothing else runs", () => {
  const armed = { at: ALARM.toISOString() };
  const before = (ms) => new Date(at(ALARM) - ms);
  assert.equal(earlyRefusal(armed, null, before(HOUR)), null);
  assert.equal(earlyRefusal(armed, { phase: 'stopped' }, before(1000)), null);
  assert.match(earlyRefusal(armed, null, before(HOUR + 1000)), /hour before/);
  assert.match(earlyRefusal(armed, null, ALARM), /already due/);
  assert.match(earlyRefusal(armed, null, new Date(at(ALARM) + MIN)), /already due/);
  assert.match(earlyRefusal({ at: null }, null, before(MIN)), /No alarm/);
  assert.match(earlyRefusal(null, null, before(MIN)), /No alarm/);
  for (const running of [{ phase: 'ringing' }, { phase: 'passed', recheckDueAt: ALARM.toISOString() }]) {
    assert.match(earlyRefusal(armed, running, before(MIN)), /already running/);
  }
});

test('an early check-in that passed was its alarm: the next one is armed and that alarm never rings, even if they stop the wait', async () => {
  for (const phase of ['passed', 'stopped']) {
    rmSync(join(dataDir, 'armed.json'), { force: true });
    started = [];
    const arming = build();
    time = at(ALARM) - 8 * HOUR;
    await arming.rearm();
    time = at(ALARM) - 20 * MIN;
    session = { kind: 'early', phase, alarmAt: ALARM.toISOString(), passedAt: new Date(time).toISOString(), recheckDueAt: new Date(time + 30 * MIN).toISOString() };
    synced = [];
    await arming.tick();
    const next = new Date(2026, 11, 4, 6, 30);
    assert.equal(store.read('armed').at, next.toISOString(), phase);
    assert.deepEqual(synced, [[next, '23:30']], phase);
    time = at(ALARM);
    await arming.tick();
    assert.deepEqual(started, [], phase);
  }
});

test('an early check-in stopped before it passed leaves its alarm to ring', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 20 * MIN;
  session = { kind: 'early', phase: 'stopped', alarmAt: ALARM.toISOString(), endedAt: new Date(time).toISOString() };
  await arming.tick();
  assert.equal(store.read('armed').at, ALARM.toISOString());
  time = at(ALARM);
  await arming.tick();
  assert.deepEqual(started, ['morning']);
});

test('a session that ends inside the wait lets go of keep-awake, and the next tick claims it again', async () => {
  const arming = build();
  await arming.rearm();
  time = at(ALARM) - 5 * MIN;
  await arming.tick();
  // The helper holds one claim for everyone, so the session's release drops the wait's too.
  session = { kind: 'early', phase: 'stopped' };
  system.keepAwake(false);
  time += 5000;
  await arming.tick();
  assert.equal(awake.at(-1), true);
  assert.equal(warmed, 1);
  time = at(ALARM);
  await arming.tick();
  assert.deepEqual(started, ['morning']);
});

test('a rehearsal is refused while anything runs and in the 10 minutes before the armed alarm', () => {
  const armed = { at: ALARM.toISOString() };
  const before = (ms) => new Date(at(ALARM) - ms);
  assert.equal(rehearsalRefusal(armed, null, before(10 * MIN)), null);
  assert.equal(rehearsalRefusal(armed, { phase: 'gaveUp' }, before(HOUR)), null);
  assert.equal(rehearsalRefusal({ at: null }, null, before(MIN)), null);
  assert.equal(rehearsalRefusal(null, null, before(MIN)), null);
  assert.match(rehearsalRefusal(armed, null, before(10 * MIN - 1000)), /under 10 minutes/);
  assert.match(rehearsalRefusal(armed, null, new Date(at(ALARM) + MIN)), /under 10 minutes/);
  for (const running of [{ phase: 'ringing' }, { phase: 'passed', recheckDueAt: ALARM.toISOString() }]) {
    assert.match(rehearsalRefusal(armed, running, before(HOUR)), /already running/);
  }
});

test('a rehearsal, passed or ringing, never moves the armed alarm, and the alarm still rings at its time', async () => {
  for (const phase of ['passed', 'ringing']) {
    rmSync(join(dataDir, 'armed.json'), { force: true });
    started = [];
    const arming = build();
    time = at(ALARM) - 8 * HOUR;
    await arming.rearm();
    time = at(ALARM) - 30 * MIN;
    session = { kind: 'rehearsal', phase, startedAt: new Date(time).toISOString(), ringsAt: new Date(time + 10_000).toISOString(), passedAt: new Date(time + 5 * MIN).toISOString() };
    synced = [];
    await arming.tick();
    assert.equal(store.read('armed').at, ALARM.toISOString(), phase);
    assert.deepEqual(synced, [], phase);
    time = at(ALARM);
    await arming.tick();
    assert.deepEqual(started, ['morning'], phase);
  }
});

const withPlan = (on, plan) => ({ ...defaultSettings(), extras: { ...defaultSettings().extras, plan: on }, plan });

test("the reminder asks for tomorrow's plan while Plan when you stand is on and none is written", async () => {
  for (const [settings, asks] of [[withPlan(true, ''), true], [withPlan(true, 'Kettle on'), false], [withPlan(false, ''), false], [defaultSettings(), false]]) {
    store.write('settings', settings);
    await build().rearm();
    assert.equal(planAsks.at(-1), asks, JSON.stringify(settings.extras));
  }
});

test("once a morning has used its plan up, tonight's reminder is registered again and asks for the next one", async () => {
  store.write('settings', withPlan(true, 'Kettle on'));
  const arming = build();
  await arming.rearm();
  store.write('settings', withPlan(true, ''));
  await arming.refreshReminder();
  assert.deepEqual(synced, [[ALARM, '23:30'], [ALARM, '23:30']]);
  assert.deepEqual(planAsks, [false, true]);
  rmSync(join(dataDir, 'armed.json'));
  await arming.refreshReminder();
  assert.equal(synced.length, 2);
});
