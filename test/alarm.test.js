import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-alarm-'));
process.env.DATA_DIR = dataDir;
const store = await import('../server/store.js');
const { AlarmController, STOP_PHRASE } = await import('../server/alarm.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

const MIN = 60_000;
let time;
let calls;
let lampFails;
let audioFails;
let pageFails;
let launchGate;
// Whether each page open was told the old page closes itself.
let waitedForOldPage;
let audioGate;
let reading;
const clock = { now: () => new Date(time) };
const system = {
  readVolume: async () => {
    calls.push('readVolume');
    return reading;
  },
  prepareAudio: async () => {
    calls.push('prepareAudio');
    await audioGate;
    if (audioFails) throw new Error('no audio');
    calls.push('alarm volume set');
  },
  restoreVolume: async ({ level, muted }) => calls.push(`restoreVolume(${level}${muted ? ' muted' : ''})`),
  screenOn: async () => calls.push('screenOn'),
  openAlarmPage: async (oldPageCloses) => {
    calls.push('openAlarmPage');
    waitedForOldPage.push(oldPageCloses);
    await launchGate;
    if (pageFails) throw new Error('no chrome');
  },
  openAlarmWindow: async () => {
    calls.push('openAlarmWindow');
    await launchGate;
  },
  readMemory: async () => {
    calls.push('readMemory');
    return { physMB: 2048, commitMB: 6144 };
  },
  keepAwake: (on) => calls.push(`keepAwake(${on})`),
  keepDisplayOn: (on) => calls.push(`keepDisplayOn(${on})`),
  backupSound: (on) => calls.push(`backupSound(${on})`),
  lamp: async (on) => {
    calls.push(`lamp(${on})`);
    if (lampFails) throw new Error('lamp offline');
  },
};
const vision = { warm: () => calls.push('warm'), release: () => calls.push('release') };
const controller = (options = {}) => new AlarmController({ system, store, clock, vision, volume: createVolumeKeeper({ system: options.system ?? system, store }), ...options });
const build = () => controller();
const count = (name) => calls.filter((call) => call === name).length;
const forgetVolume = () => rmSync(join(dataDir, 'volume-restore.json'), { force: true });

beforeEach(() => {
  time = Date.parse('2026-12-03T06:00:00Z');
  calls = [];
  lampFails = false;
  audioFails = false;
  pageFails = false;
  launchGate = null;
  waitedForOldPage = [];
  audioGate = null;
  reading = '0.12 True Speakers (Realtek)';
  rmSync(join(dataDir, 'session.json'), { force: true });
  forgetVolume();
});

// Lets a step the controller started without waiting for it run to its end.
const settle = () => new Promise((resolve) => setImmediate(resolve));
const volumeCalls = () => calls.filter((call) => /olume/.test(call));

after(() => rmSync(dataDir, { recursive: true, force: true }));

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
  for (const name of ['openAlarmPage', 'keepAwake(true)', 'keepDisplayOn(true)', 'warm']) assert.equal(count(name), 1, name);
  time += 5 * MIN;
  await alarm.pass();
  time += MIN - 1000;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'rehearsal');
  time += 1000;
  await alarm.tick();
  assert.deepEqual(alarm.current(), { kind: 'recheck', phase: 'ringing', startedAt: new Date(time).toISOString(), rehearsal: true });
  assert.deepEqual([count('openAlarmPage'), count('openAlarmWindow')], [1, 1]);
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

// The window left on the profile can take half a minute to close before Chrome even starts.
test('a start does not wait for its page, which is not opened twice while it opens and gets 30 seconds once Chrome is up', async () => {
  let launched;
  launchGate = new Promise((resolve) => (launched = resolve));
  const alarm = build();
  await alarm.start('morning');
  time += 45_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  launched();
  await settle();
  time += 29_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  time += 1000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
  // The start's page waits for the old page that closes itself; a page found silent waits for nothing.
  assert.deepEqual(waitedForOldPage, [true, false]);
});

// The old page can still beat while it closes, as the re-check's window does when it asks to go full screen.
test("an old page's beats while the new one opens do not cut the new one's time short", async () => {
  let launched;
  launchGate = new Promise((resolve) => (launched = resolve));
  const alarm = build();
  await alarm.start('morning');
  alarm.heartbeat(false);
  time += 11_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  launched();
  await settle();
});

test('an open stuck for 2 minutes is tried again', async () => {
  launchGate = new Promise(() => {});
  const alarm = build();
  await alarm.start('morning');
  time += 119_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 1);
  time += 1000;
  alarm.tick();
  await settle();
  assert.equal(count('openAlarmPage'), 2);
});

// The re-check's first look is quiet by design, so its window waiting for the old one to close is not silence to fill.
test("a re-check's quiet look brings no backup sound while its window waits, and its silence counts from the window", async () => {
  let launched;
  launchGate = new Promise((resolve) => (launched = resolve));
  const alarm = build();
  await alarm.start('recheck');
  for (let step = 0; step < 9; step++) {
    time += 10_000;
    await alarm.tick();
  }
  assert.equal(backup(true), 0);
  launched();
  await settle();
  time += 29_000;
  await alarm.tick();
  assert.equal(backup(true), 0);
  time += 1000;
  await alarm.tick();
  assert.equal(backup(true), 1);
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
  await settle();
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
  await settle();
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
  assert.equal(count('openAlarmWindow'), 1);
});

test('a re-check opens in a normal window and is opened that way again when its page is lost; a morning opens full screen', async () => {
  const alarm = build();
  await alarm.start('morning');
  assert.deepEqual([count('openAlarmPage'), count('openAlarmWindow')], [1, 0]);
  await alarm.pass();
  time += 30 * MIN;
  await alarm.tick();
  await settle();
  assert.equal(alarm.current().kind, 'recheck');
  time += 30_000;
  await alarm.tick();
  assert.deepEqual([count('openAlarmPage'), count('openAlarmWindow')], [1, 2]);
});

test('a ringing re-check goes full screen once it asks to, and a page lost after that opens full screen again', async () => {
  const alarm = build();
  await alarm.start('recheck');
  time += 1000;
  const escalated = await alarm.escalate();
  await settle();
  assert.equal(escalated.escalatedAt, new Date(time).toISOString());
  assert.equal(escalated.phase, 'ringing');
  assert.deepEqual(store.read('session'), escalated);
  assert.deepEqual([count('openAlarmWindow'), count('openAlarmPage')], [1, 1]);
  time += 1000;
  assert.deepEqual(await alarm.escalate(), escalated);
  assert.equal(count('openAlarmPage'), 1);
  time += 30_000;
  await alarm.tick();
  assert.deepEqual([count('openAlarmWindow'), count('openAlarmPage')], [1, 2]);
});

test('only a ringing re-check can go full screen', async () => {
  const alarm = build();
  await assert.rejects(alarm.escalate(), /re-check/);
  await alarm.start('morning');
  await assert.rejects(alarm.escalate(), /re-check/);
  await alarm.pass();
  await assert.rejects(alarm.escalate(), /re-check/);
  time += 30 * MIN;
  await alarm.tick();
  await alarm.pass();
  await assert.rejects(alarm.escalate(), /re-check/);
  assert.equal(count('openAlarmPage'), 1);
  assert.equal(alarm.current().escalatedAt, undefined);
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

test('the ring turns the screen on as it starts, and again every 10 seconds only while it rings', async () => {
  const alarm = build();
  await alarm.start('morning');
  assert.equal(count('screenOn'), 1);
  time += 5000;
  await alarm.tick();
  assert.equal(count('screenOn'), 1);
  time += 5000;
  await alarm.tick();
  assert.equal(count('screenOn'), 2);
  await alarm.pass();
  time += 10_000;
  await alarm.tick();
  assert.equal(count('screenOn'), 2);
});

test('a ringing session found on disk turns the screen on at its first tick', async () => {
  await build().start('morning');
  calls = [];
  await build().tick();
  assert.equal(count('screenOn'), 1);
});

test('the volume they left is kept on disk before the alarm sets its own, and put back, mute and all, once it stops ringing', async () => {
  for (const end of [(alarm) => alarm.pass(), (alarm) => alarm.stop(STOP_PHRASE)]) {
    rmSync(join(dataDir, 'session.json'), { force: true });
    calls = [];
    const alarm = build();
    await alarm.start('morning');
    assert.deepEqual(volumeCalls(), ['readVolume', 'alarm volume set']);
    assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
    await alarm.tick();
    await end(alarm);
    await settle();
    assert.deepEqual(volumeCalls().slice(2), ['alarm volume set', 'restoreVolume(0.12 muted)']);
    assert.equal(store.read('volume-restore', null), null);
  }
});

test('a level left on disk by a restart or a quit is put back as soon as the app starts with nothing ringing', async () => {
  store.write('volume-restore', { level: 0.25, muted: false });
  build();
  await settle();
  assert.deepEqual(calls, ['restoreVolume(0.25)']);
  assert.equal(store.read('volume-restore', null), null);
});

test('a level left on disk waits while a session found on start still rings, and goes back when that ring ends', async () => {
  await build().start('morning');
  calls = [];
  const resumed = build();
  await settle();
  await resumed.tick();
  assert.equal(calls.filter((call) => call.startsWith('restoreVolume')).length, 0);
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
  await resumed.stop(STOP_PHRASE);
  await settle();
  assert.deepEqual(calls.filter((call) => call.startsWith('restoreVolume')), ['restoreVolume(0.12 muted)']);
  assert.equal(store.read('volume-restore', null), null);
});

test("each ring of a morning puts their volume back, so the half hour before the re-check isn't at full volume", async () => {
  const alarm = build();
  await alarm.start('morning');
  await alarm.pass();
  reading = '0.30 False Speakers (Realtek)';
  time += 30 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'recheck');
  await alarm.pass();
  await settle();
  assert.deepEqual(calls.filter((call) => call.startsWith('restoreVolume')), ['restoreVolume(0.12 muted)', 'restoreVolume(0.3)']);
});

test('a morning that takes over a ringing rehearsal keeps the volume from before the rehearsal', async () => {
  const alarm = build();
  await alarm.start('rehearsal', { ringsAt: new Date(time).toISOString() });
  reading = '1.00 False Speakers (Realtek)';
  time += 5 * MIN;
  await alarm.start('morning');
  await alarm.stop(STOP_PHRASE);
  await settle();
  assert.equal(count('readVolume'), 1);
  assert.deepEqual(calls.filter((call) => call.startsWith('restoreVolume')), ['restoreVolume(0.12 muted)']);
});

test('their volume goes back only after an alarm volume still being set, so it is never left at full', async () => {
  const alarm = build();
  await alarm.start('morning');
  let release;
  audioGate = new Promise((resolve) => (release = resolve));
  const ticking = alarm.tick();
  await alarm.pass();
  await settle();
  assert.equal(calls.filter((call) => call.startsWith('restoreVolume')).length, 0);
  release();
  await ticking;
  await settle();
  assert.deepEqual(volumeCalls().slice(-2), ['alarm volume set', 'restoreVolume(0.12 muted)']);
});

test('a volume that could not be read is not put back', async () => {
  const alarm = controller({ system: { ...system, readVolume: async () => { throw new Error('no device'); } } });
  await alarm.start('morning');
  await alarm.pass();
  await settle();
  assert.equal(calls.filter((call) => call.startsWith('restoreVolume')).length, 0);
  assert.equal(alarm.current().phase, 'passed');
});

test('each change of the session is reported with what it was before and what it became', async () => {
  const changes = [];
  const alarm = controller({ onChange: (before, after) => changes.push([before.phase, after.phase]) });
  await alarm.start('rehearsal', { ringsAt: new Date(time).toISOString() });
  await alarm.pass();
  await alarm.tick();
  await alarm.stop(STOP_PHRASE);
  assert.deepEqual(changes, [['ringing', 'passed'], ['passed', 'stopped']]);
});

const backup = (on) => count(`backupSound(${on})`);

test('a ringing session with no beat for 30 seconds turns the backup sound on once', async () => {
  const alarm = build();
  await alarm.start('morning');
  await settle();
  time += 29_000;
  await alarm.tick();
  assert.equal(backup(true), 0);
  for (let i = 0; i < 4; i++) {
    time += 1000;
    await alarm.tick();
  }
  assert.equal(backup(true), 1);
});

test('a visible or a hidden beat turns the backup sound off, and 30 more silent seconds turn it on again', async () => {
  const alarm = build();
  await alarm.start('morning');
  await settle();
  for (const hidden of [false, true]) {
    time += 30_000;
    await alarm.tick();
    alarm.heartbeat(hidden);
  }
  assert.equal(backup(true), 2);
  assert.equal(backup(false), 2);
  time += 30_000;
  await alarm.tick();
  assert.equal(backup(true), 3);
});

test('stopping while the backup sound is on turns it off', async () => {
  const alarm = build();
  await alarm.start('morning');
  await settle();
  time += 30_000;
  await alarm.tick();
  await alarm.stop(STOP_PHRASE);
  assert.equal(backup(false), 1);
});

test('a beat inside the first 30 seconds means the backup sound never turns on', async () => {
  const alarm = build();
  await alarm.start('morning');
  time += 20_000;
  alarm.heartbeat(true);
  time += 20_000;
  await alarm.tick();
  assert.equal(backup(true), 0);
});

test('a restart that finds a ringing session counts 30 seconds from construction', async () => {
  await build().start('morning');
  time += 5 * MIN;
  const resumed = build();
  await resumed.tick();
  assert.equal(backup(true), 0);
  time += 30_000;
  await resumed.tick();
  assert.equal(backup(true), 1);
});

const WARM_UP = 4 * MIN;
const warmingUp = () => ({ ringsAt: new Date(time + WARM_UP).toISOString() });

test('a morning warming up starts at once, keeps the time it rings at and their volume, but raises nothing and lights nothing yet', async () => {
  const alarm = build();
  const { ringsAt } = warmingUp();
  await alarm.start('morning', { ringsAt });
  for (const name of ['keepAwake(true)', 'keepDisplayOn(true)', 'readVolume', 'warm', 'openAlarmPage']) assert.equal(count(name), 1, name);
  for (const name of ['prepareAudio', 'lamp(true)']) assert.equal(count(name), 0, name);
  assert.equal(alarm.current().ringsAt, ringsAt);
  assert.equal(alarm.current().phase, 'ringing');
});

// Ten seconds ahead, so the volume is set by the time the song starts.
test('the volume goes up and the lamp comes on only from ten seconds before the ring; the lamp once, the volume every tick', async () => {
  const alarm = build();
  const ring = time + WARM_UP;
  await alarm.start('morning', warmingUp());
  while (time < ring - 11_000) {
    time += 1000;
    await alarm.tick();
  }
  for (const name of ['prepareAudio', 'lamp(true)']) assert.equal(count(name), 0, name);
  time = ring - 10_000;
  await alarm.tick();
  for (const name of ['prepareAudio', 'lamp(true)']) assert.equal(count(name), 1, name);
  for (let i = 0; i < 3; i++) {
    time += 1000;
    await alarm.tick();
  }
  assert.equal(count('prepareAudio'), 4);
  assert.equal(count('lamp(true)'), 1);
});

test('a restart in the warm-up still lights the lamp at the ring, and one after the ring does not light it again', async () => {
  const ring = time + WARM_UP;
  await build().start('morning', warmingUp());
  time = ring - MIN;
  const restarted = build();
  await restarted.tick();
  assert.equal(count('lamp(true)'), 0);
  time = ring;
  await restarted.tick();
  assert.equal(count('lamp(true)'), 1);
  time += MIN;
  await build().tick();
  assert.equal(count('lamp(true)'), 1);
});

test('a rehearsal raises the volume and lights the lamp only from ten seconds before its ring too', async () => {
  const alarm = build();
  await alarm.start('rehearsal', { ringsAt: new Date(time + 30_000).toISOString() });
  for (const name of ['prepareAudio', 'lamp(true)']) assert.equal(count(name), 0, name);
  time += 20_000;
  await alarm.tick();
  for (const name of ['prepareAudio', 'lamp(true)']) assert.equal(count(name), 1, name);
});

test("a rehearsal's countdown starts when its screen opens, however long the window before it took to close", async () => {
  const alarm = build();
  let launch;
  launchGate = new Promise((resolve) => (launch = resolve));
  await alarm.start('rehearsal', { ringsAt: new Date(time + 30_000).toISOString() });
  time += 23_000;
  launch();
  await settle();
  assert.equal(alarm.current().ringsAt, new Date(time + 30_000).toISOString());
});

test('a morning still rings at its time however long its screen took to open', async () => {
  const alarm = build();
  const { ringsAt } = warmingUp();
  let launch;
  launchGate = new Promise((resolve) => (launch = resolve));
  await alarm.start('morning', { ringsAt });
  time += 23_000;
  launch();
  await settle();
  assert.equal(alarm.current().ringsAt, ringsAt);
});

test('a page lost during the warm-up is opened again as during a ring', async () => {
  const alarm = build();
  await alarm.start('morning', warmingUp());
  await settle();
  time += 30_000;
  await alarm.tick();
  assert.equal(count('openAlarmPage'), 2);
});

test('a page dead through the warm-up never brings the backup sound before the ring, and brings it 30 seconds after', async () => {
  const alarm = build();
  const ring = time + WARM_UP;
  await alarm.start('morning', warmingUp());
  while (time < ring + 29_000) {
    time += 1000;
    await alarm.tick();
  }
  assert.equal(backup(true), 0);
  time += 1000;
  await alarm.tick();
  assert.equal(backup(true), 1);
});

test('a page lost just before the ring is missed from the ring, and one lost after it from its last beat', async () => {
  const alarm = build();
  const ring = time + WARM_UP;
  await alarm.start('morning', warmingUp());
  await settle();
  time = ring - 5000;
  alarm.heartbeat(false);
  time = ring + 29_000;
  await alarm.tick();
  assert.equal(backup(true), 0);
  time = ring + 30_000;
  await alarm.tick();
  assert.equal(backup(true), 1);
  alarm.heartbeat(false);
  time += 29_000;
  await alarm.tick();
  assert.equal(backup(true), 1);
  time += 1000;
  await alarm.tick();
  assert.equal(backup(true), 2);
});

test('free memory is logged as a session starts and every minute while it rings, never while it waits', async () => {
  const alarm = build();
  await alarm.start('morning');
  assert.equal(count('readMemory'), 1);
  for (let tick = 0; tick < 11; tick++) {
    time += 5000;
    alarm.heartbeat(false);
    await alarm.tick();
  }
  assert.equal(count('readMemory'), 1);
  time += 5000;
  await alarm.tick();
  assert.equal(count('readMemory'), 2);
  await alarm.pass();
  time += 5 * MIN;
  await alarm.tick();
  assert.equal(count('readMemory'), 2);
});

const PROGRESS = { steps: [{ type: 'drink' }, { type: 'washroom' }], index: 1, upAt: '2026-12-03T06:01:00.000Z', tasks: [{ type: 'drink', ms: 9000 }], thoughtUsed: true, awaySince: null, exitAt: null };

test("a beat from the ringing session's page keeps its progress on the session and on disk, through ticks", async () => {
  const alarm = build();
  await alarm.start('morning');
  alarm.heartbeat(false, { startedAt: alarm.current().startedAt, progress: PROGRESS });
  assert.deepEqual(alarm.current().progress, PROGRESS);
  assert.deepEqual(store.read('session').progress, PROGRESS);
  time += 5000;
  await alarm.tick();
  assert.deepEqual(alarm.current().progress, PROGRESS);
});

test("a page of another session, or one that beats after the ring ended, can't write progress", async () => {
  const alarm = build();
  await alarm.start('morning');
  alarm.heartbeat(false, { startedAt: new Date(time - MIN).toISOString(), progress: PROGRESS });
  alarm.heartbeat(false, { progress: PROGRESS });
  assert.equal(alarm.current().progress, undefined);
  await alarm.pass();
  alarm.heartbeat(false, { startedAt: alarm.current().startedAt, progress: PROGRESS });
  assert.equal(alarm.current().progress, undefined);
  assert.equal(store.read('session').progress, undefined);
});

test('progress that is not an object is ignored without a fault', async () => {
  const alarm = build();
  await alarm.start('morning');
  const { startedAt } = alarm.current();
  for (const progress of ['x', [PROGRESS], null, 5]) alarm.heartbeat(false, { startedAt, progress });
  assert.equal(alarm.current().progress, undefined);
});

test('progress the page sends again unchanged is not saved again', async () => {
  let writes = 0;
  const alarm = controller({ store: { ...store, write: (...args) => (writes++, store.write(...args)) } });
  await alarm.start('morning');
  const { startedAt } = alarm.current();
  writes = 0;
  alarm.heartbeat(false, { startedAt, progress: PROGRESS });
  alarm.heartbeat(true, { startedAt, progress: structuredClone(PROGRESS) });
  assert.equal(writes, 1);
  alarm.heartbeat(false, { startedAt, progress: { ...PROGRESS, index: 0 } });
  assert.equal(writes, 2);
});

test("progress never reaches the morning's record or the re-check's copy of the morning", async () => {
  const alarm = build();
  await alarm.start('morning');
  alarm.heartbeat(false, { startedAt: alarm.current().startedAt, progress: PROGRESS });
  await alarm.pass({ upAt: PROGRESS.upAt, tasks: PROGRESS.tasks });
  time += 30 * MIN;
  await alarm.tick();
  assert.equal(alarm.current().kind, 'recheck');
  assert.equal(alarm.current().morning.progress, undefined);
  assert.equal(store.read('session').morning.progress, undefined);
  await alarm.pass();
  const record = JSON.parse(readFileSync(join(dataDir, 'mornings.jsonl'), 'utf8').trim().split('\n').at(-1));
  assert.equal(record.ringAt, alarm.current().morning.startedAt);
  assert.equal(record.progress, undefined);
});
