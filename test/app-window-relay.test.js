import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-relay-'));
process.env.DATA_DIR = dataDir;
const { createAppWindow } = await import('../server/app-window.js');
const { AlarmController, STOP_PHRASE } = await import('../server/alarm.js');
const { endNotice } = await import('../server/session.js');
const { createSystem } = await import('../server/system.js');
const { isActive } = await import('../public/js/logic/active.js');
const store = await import('../server/store.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

after(() => rmSync(dataDir, { recursive: true, force: true }));

const free = () => false;

function setup() {
  let time = Date.parse('2026-12-03T06:00:00Z');
  const opened = [];
  const appWindow = createAppWindow({ open: async () => opened.push(time), now: () => new Date(time) });
  return { appWindow, opened, at: (ms) => (time = Date.parse('2026-12-03T06:00:00Z') + ms) };
}

test('a page asked for reaches the window with its next beat, once', () => {
  const { appWindow } = setup();
  appWindow.ask('test');
  assert.deepEqual(appWindow.beat(), { route: 'test', notice: null });
  assert.deepEqual(appWindow.beat(), { route: null, notice: null });
});

test('a session that closed the window opens it again on Settings with its notice, on the next tick only', async () => {
  const { appWindow, opened, at } = setup();
  appWindow.beat();
  at(60_000);
  appWindow.sessionEnded('2026-12-03T06:00:30.000Z', 'Rehearsal ended · nothing saved');
  assert.deepEqual(opened, []);
  await appWindow.tick(free);
  await appWindow.tick(free);
  assert.equal(opened.length, 1);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Rehearsal ended · nothing saved' });
  assert.deepEqual(appWindow.beat(), { route: null, notice: null });
});

test('a window opened again by hand during the session only gets the notice', async () => {
  const { appWindow, opened, at } = setup();
  at(60_000);
  appWindow.beat();
  appWindow.sessionEnded('2026-12-03T06:00:30.000Z', 'Morning done early · re-check at 07:12');
  await appWindow.tick(free);
  assert.deepEqual(opened, []);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Morning done early · re-check at 07:12' });
});

test('no window is opened while the alarm has the profile, and none later for that ending; the notice still waits', async () => {
  const { appWindow, opened, at } = setup();
  at(60_000);
  appWindow.sessionEnded('2026-12-03T06:00:30.000Z', 'Rehearsal ended · nothing saved');
  await appWindow.tick(() => true);
  await appWindow.tick(free);
  assert.deepEqual(opened, []);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Rehearsal ended · nothing saved' });
});

test('a rehearsal that ends just as a real morning starts never touches the alarm profile', async () => {
  const touched = [];
  const real = createSystem({ run: async (cmd) => (touched.push(cmd), { stdout: '[]' }), start: (cmd) => touched.push(cmd), lampPort: () => null });
  const appWindow = createAppWindow({ open: () => real.openApp() });
  const quiet = async () => {};
  const system = { prepareAudio: quiet, openAlarmPage: quiet, lamp: quiet, keepAwake: () => {}, backupSound: () => {}, keepDisplayOn: () => {} };
  const onChange = (before, after) => {
    const notice = endNotice(before, after);
    if (notice) appWindow.sessionEnded(before.startedAt, notice);
  };
  const alarm = new AlarmController({ system, store, clock: { now: () => new Date() }, vision: { warm: () => {}, release: () => {} }, volume: createVolumeKeeper({ system, store }), onChange });
  const rehearsal = await alarm.start('rehearsal', { ringsAt: new Date().toISOString() });
  await alarm.endRehearsal(rehearsal.startedAt);
  await alarm.start('morning');
  await appWindow.tick(() => isActive(alarm.current()));
  assert.deepEqual(touched, []);
  assert.equal(appWindow.beat().notice, 'Rehearsal ended · nothing saved');
  await alarm.stop(STOP_PHRASE);
});

test('a page asked for and a notice travel together, neither replacing the other', () => {
  const { appWindow } = setup();
  appWindow.sessionEnded('2026-12-03T06:00:30.000Z', 'Rehearsal ended · nothing saved');
  appWindow.ask('test');
  assert.deepEqual(appWindow.beat(), { route: 'test', notice: 'Rehearsal ended · nothing saved' });
  appWindow.ask('thoughts');
  appWindow.sessionEnded('2026-12-03T06:00:30.000Z', 'Morning done early · re-check at 07:12');
  assert.deepEqual(appWindow.beat(), { route: 'thoughts', notice: 'Morning done early · re-check at 07:12' });
});
