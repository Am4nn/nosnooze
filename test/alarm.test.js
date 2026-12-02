import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-alarm-'));
process.env.DATA_DIR = dataDir;
const store = await import('../server/store.js');
const { AlarmController, STOP_PHRASE } = await import('../server/alarm.js');

const MIN = 60_000;
let time;
let calls;
let lampFails;
let audioFails;
let pageFails;
let launchMs;
let audioGate;
const clock = { now: () => new Date(time) };
const system = {
  prepareAudio: async () => {
    calls.push('prepareAudio');
    await audioGate;
    if (audioFails) throw new Error('no audio');
  },
  openAlarmPage: async () => {
    calls.push('openAlarmPage');
    time += launchMs;
    if (pageFails) throw new Error('no chrome');
  },
  keepAwake: (on) => calls.push(`keepAwake(${on})`),
  keepDisplayOn: (on) => calls.push(`keepDisplayOn(${on})`),
  lamp: async (on) => {
    calls.push(`lamp(${on})`);
    if (lampFails) throw new Error('lamp offline');
  },
};
const vision = { warm: () => calls.push('warm'), release: () => calls.push('release') };
const build = () => new AlarmController({ system, store, clock, vision });
const count = (name) => calls.filter((call) => call === name).length;

beforeEach(() => {
  time = Date.parse('2026-12-03T06:00:00Z');
  calls = [];
  lampFails = false;
  audioFails = false;
  pageFails = false;
  launchMs = 0;
  audioGate = null;
  rmSync(join(dataDir, 'session.json'), { force: true });
});

afterEach(() => rmSync(join(dataDir, 'session.json'), { force: true }));

test('start prepares everything once and persists the session', async () => {
  const alarm = build();
  await alarm.start('morning');
  for (const name of ['prepareAudio', 'openAlarmPage', 'keepAwake(true)', 'lamp(true)']) assert.equal(count(name), 1, name);
  assert.deepEqual(store.read('session'), alarm.current());
  assert.equal(alarm.current().phase, 'ringing');
});

test('an early check-in rings like a morning and keeps the alarm time it stands in for', async () => {
  const alarm = build();
  const alarmAt = new Date(time + 30 * MIN).toISOString();
  await alarm.start('early', { alarmAt });
  assert.equal(alarm.current().kind, 'early');
  assert.equal(alarm.current().alarmAt, alarmAt);
  for (const name of ['prepareAudio', 'openAlarmPage', 'keepAwake(true)', 'keepDisplayOn(true)', 'lamp(true)', 'warm']) assert.equal(count(name), 1, name);
});

test('the alarm time arriving while an early check-in still rings starts no second session', async () => {
  const alarm = build();
  await alarm.start('early', { alarmAt: new Date(time + 30 * MIN).toISOString() });
  const early = alarm.current();
  time += 30 * MIN;
  await alarm.start('morning');
  assert.deepEqual(alarm.current(), early);
  assert.equal(count('openAlarmPage'), 1);
});

test('a rehearsal rings like a morning, and its demo re-check one minute after the pass is a rehearsal too', async () => {
  const alarm = build();
  await alarm.start('rehearsal', { ringsAt: new Date(time + 30_000).toISOString() });
  for (const name of ['prepareAudio', 'openAlarmPage', 'keepAwake(true)', 'keepDisplayOn(true)', 'lamp(true)', 'warm']) assert.equal(count(name), 1, name);
  time += 5 * MIN;
  await alarm.pass();
  time += MIN - 1000;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'rehearsal');
  time += 1000;
  await alarm.tick();
  assert.deepEqual(alarm.current(), { kind: 'recheck', phase: 'ringing', startedAt: new Date(time).toISOString(), rehearsal: true });
  assert.equal(count('openAlarmPage'), 2);
  await alarm.pass();
  assert.equal(count('keepAwake(false)'), 1);
});

test('a rehearsal, or its re-check, still ringing when the real alarm starts gives way to the morning', async () => {
  for (const rehearse of [async () => {}, async (alarm) => {
    await alarm.pass();
    time += MIN;
    await alarm.tick();
  }]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    const alarm = build();
    await alarm.start('rehearsal', { ringsAt: new Date(time + 10_000).toISOString() });
    await rehearse(alarm);
    time += 5 * MIN;
    await alarm.start('morning');
    assert.deepEqual(alarm.current(), { kind: 'morning', phase: 'ringing', startedAt: new Date(time).toISOString() });
  }
});

test('Esc ends a rehearsal at any point, its wait and its re-check included, and lets go of what it held', async () => {
  for (const reach of [async () => {}, (alarm) => alarm.pass(), async (alarm) => {
    await alarm.pass();
    time += MIN;
    await alarm.tick();
  }]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    calls = [];
    const alarm = build();
    await alarm.start('rehearsal', { ringsAt: new Date(time + 10_000).toISOString() });
    await reach(alarm);
    const ended = await alarm.endRehearsal(alarm.current().startedAt);
    assert.equal(ended.phase, 'stopped');
    assert.equal(count('keepAwake(false)'), 1);
  }
});

test('Esc never ends a real alarm, nor the morning that took the place of a rehearsal', async () => {
  const alarm = build();
  await alarm.start('morning');
  await assert.rejects(alarm.endRehearsal(alarm.current().startedAt), /rehearsal/);
  rmSync(join(dataDir, 'session.json'));
  const replaced = build();
  await replaced.start('rehearsal', { ringsAt: new Date(time + 10_000).toISOString() });
  const leftover = replaced.current().startedAt;
  time += 5 * MIN;
  await replaced.start('morning');
  await assert.rejects(replaced.endRehearsal(leftover), /rehearsal/);
  assert.equal(replaced.current().phase, 'ringing');
});

test('a second start while ringing changes nothing', async () => {
  const alarm = build();
  await alarm.start('morning');
  const first = alarm.current();
  time += MIN;
  await alarm.start('morning');
  assert.equal(alarm.current().startedAt, first.startedAt);
  assert.equal(count('openAlarmPage'), 1);
});

test('tick reopens the page when heartbeats stop for 10 seconds', async () => {
  const alarm = build();
  await alarm.start('morning');
  time += 9000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  alarm.heartbeat(false);
  time += 9000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  time += 2000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
});

test('a page just opened gets 30 seconds for its first heartbeat, counted from when Chrome is up', async () => {
  launchMs = 20_000;
  const alarm = build();
  await alarm.start('morning');
  launchMs = 0;
  time += 29_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  time += 1000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
});

test('a ringing session found on disk resumes ringing', async () => {
  await build().start('morning');
  calls = [];
  const resumed = build();
  await resumed.tick();
  assert.equal(count('openAlarmPage'), 1);
  assert.equal(resumed.current().phase, 'ringing');
});

test('a re-check starts 30 minutes after a pass and keep-awake ends when it passes', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.pass();
  assert.equal(alarm.current().phase, 'passed');
  assert.equal(count('keepAwake(false)'), 0);
  time += 29 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'morning');
  time += MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'recheck');
  assert.equal(alarm.current().phase, 'ringing');
  await alarm.pass();
  assert.equal(count('keepAwake(false)'), 1);
});

test('a re-check that is ignored gives up after 10 minutes and releases keep-awake', async () => {
  const alarm = build();
  await alarm.start('recheck');
  alarm.heartbeat(false);
  time += 10 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().phase, 'gaveUp');
  assert.equal(count('keepAwake(false)'), 1);
});

test('stop needs the phrase, ignoring case and spacing', async () => {
  const alarm = build();
  await alarm.start('morning');
  await assert.rejects(() => alarm.stop('stop'), /phrase/);
  assert.equal(alarm.current().phase, 'ringing');
  await alarm.stop(`  ${STOP_PHRASE.toUpperCase().replace(/ /g, '   ')} `);
  assert.equal(alarm.current().phase, 'stopped');
  assert.equal(count('keepAwake(false)'), 1);
});

test('a failing lamp does not stop the alarm', async () => {
  lampFails = true;
  const alarm = build();
  await alarm.start('morning');
  assert.equal(alarm.current().phase, 'ringing');
  assert.equal(count('openAlarmPage'), 1);
});

test('a failing audio preparation still keeps the PC awake and opens the page', async () => {
  audioFails = true;
  const alarm = build();
  await alarm.start('morning');
  assert.equal(count('keepAwake(true)'), 1);
  assert.equal(count('openAlarmPage'), 1);
});

test('while ringing every tick unmutes and sets the volume again, so a key at the desk or late speakers cannot quiet it', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.tick();
  await alarm.tick();
  assert.equal(count('prepareAudio'), 3);
  await alarm.pass();
  await alarm.tick();
  assert.equal(count('prepareAudio'), 3);
});

test('a page that stays hidden for 10 seconds is lost like a closed one and opened again', async () => {
  const alarm = build();
  await alarm.start('morning');
  alarm.heartbeat(false);
  for (let beat = 0; beat < 4; beat++) {
    time += 2000;
    alarm.heartbeat(true);
    await alarm.tick();
  }
  assert.equal(count('openAlarmPage'), 1);
  time += 2000;
  alarm.heartbeat(true);
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
});

test('a failing page open is retried by the heartbeat watchdog', async () => {
  pageFails = true;
  const alarm = build();
  await alarm.start('morning');
  assert.equal(alarm.current().phase, 'ringing');
  time += 10_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
});

test('a resumed ringing morning claims keep-awake again and warms the vision model again', async () => {
  await build().start('morning');
  calls = [];
  build();
  assert.deepEqual(calls, ['keepAwake(true)', 'keepDisplayOn(true)', 'warm']);
});

test('a morning warms the vision model as it starts; a re-check, which has no bed step, does not', async () => {
  await build().start('morning');
  assert.equal(count('warm'), 1);
  rmSync(join(dataDir, 'session.json'));
  calls = [];
  await build().start('recheck');
  assert.equal(count('warm'), 0);
});

test('the vision model is released as soon as the morning stops ringing, however it ends', async () => {
  for (const end of [(alarm) => alarm.pass(), (alarm) => alarm.stop(STOP_PHRASE)]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    calls = [];
    const alarm = build();
    await alarm.start('morning');
    await alarm.tick();
    assert.equal(count('release'), 0);
    await end(alarm);
    assert.equal(count('release'), 1);
  }
});

test('a resumed pending re-check still fires after a restart', async () => {
  const first = build();
  await first.start('morning');
  await first.pass();
  calls = [];
  const resumed = build();
  assert.deepEqual(calls, ['keepAwake(true)']);
  time += 30 * MIN;
  await resumed.tick();
  assert.equal(resumed.current().kind, 'recheck');
  assert.equal(count('openAlarmPage'), 1);
});

test('a re-check the laptop slept through is given up without ringing', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.pass();
  calls = [];
  time += 3 * 60 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().phase, 'gaveUp');
  assert.equal(alarm.current().kind, 'morning');
  assert.deepEqual(calls, ['keepAwake(false)']);
});

test('a stale re-check, pending or still marked ringing, never takes the place of a morning start', async () => {
  for (const stale of [(alarm) => alarm.pass(), async (alarm) => {
    await alarm.pass();
    time += 30 * MIN;
    await alarm.tick();
  }]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    const first = build();
    await first.start('morning');
    await stale(first);
    time += 24 * 60 * MIN;
    calls = [];
    const alarm = build();
    await alarm.start('morning');
    assert.equal(alarm.current().kind, 'morning');
    assert.equal(alarm.current().phase, 'ringing');
    assert.equal(alarm.current().startedAt, new Date(time).toISOString());
    assert.equal(count('openAlarmPage'), 1);
  }
});

test('stopping while a re-check is pending cancels it', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.pass();
  await alarm.stop(STOP_PHRASE);
  assert.equal(alarm.current().phase, 'stopped');
  assert.equal(count('keepAwake(false)'), 1);
  time += 60 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().phase, 'stopped');
});

test('the screen is held on only while it rings, however the ringing ends', async () => {
  const alarm = build();
  await alarm.start('morning');
  assert.equal(count('keepDisplayOn(true)'), 1);
  await alarm.pass();
  assert.equal(count('keepDisplayOn(false)'), 1);
  time += 30 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'recheck');
  assert.equal(count('keepDisplayOn(true)'), 2);
  time += 10 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().phase, 'gaveUp');
  assert.equal(count('keepDisplayOn(false)'), 2);
});

test('a tick while the start is still setting up does not open a second page', async () => {
  let release;
  audioGate = new Promise((resolve) => (release = resolve));
  const alarm = build();
  const starting = alarm.start('morning');
  time += 11_000;
  const ticking = alarm.tick();
  release();
  await Promise.all([starting, ticking]);
  assert.equal(count('openAlarmPage'), 1);
});

test('a session stopped while its re-check was pending does not keep the laptop awake after a restart', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.pass();
  await alarm.stop(STOP_PHRASE);
  calls = [];
  build();
  assert.deepEqual(calls, []);
});

test('an unreadable session file is read as no session, and says so', async () => {
  writeFileSync(join(dataDir, 'session.json'), '{"phase": "ring');
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    assert.equal(build().current(), null);
  } finally {
    console.error = original;
  }
  assert.match(logged[0], /session\.json/);
});

test('ending a session never touches the lamp', async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.stop(STOP_PHRASE);
  assert.equal(count('lamp(false)'), 0);
});

test('each change of the session is reported with what it was before and what it became', async () => {
  const changes = [];
  const alarm = new AlarmController({ system, store, clock, vision, onChange: (before, after) => changes.push([before.phase, after.phase]) });
  await alarm.start('rehearsal', { ringsAt: new Date(time).toISOString() });
  await alarm.pass();
  await alarm.tick();
  await alarm.stop(STOP_PHRASE);
  assert.deepEqual(changes, [['ringing', 'passed'], ['passed', 'stopped']]);
});
