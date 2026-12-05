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
  assert.deepEqual(appWindow.beat(), { route: 'test', notice: null, close: false });
  assert.deepEqual(appWindow.beat(), { route: null, notice: null, close: false });
});

// The session's page asks the window to close while it opens; here the window was gone before it heard the ask.
test('a session that closed the window opens it again on Settings with its notice, on the next tick only', async () => {
  const { appWindow, opened, at } = setup();
  appWindow.beat();
  at(30_000);
  appWindow.askClose(true);
  appWindow.askClose(false);
  at(60_000);
  appWindow.sessionEnded('Rehearsal ended · not counted');
  assert.deepEqual(opened, []);
  await appWindow.tick(free);
  await appWindow.tick(free);
  assert.equal(opened.length, 1);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Rehearsal ended · not counted', close: false });
  assert.deepEqual(appWindow.beat(), { route: null, notice: null, close: false });
});

// A quit waits while the window it just opened loads, so the window is never left on a page the server stopped serving.
test('a window opened after a session counts as loading until its first beat, for ten seconds at most', async () => {
  const { appWindow, opened, at } = setup();
  const reopenAt = async (ms) => {
    at(ms - 1000);
    appWindow.beat();
    at(ms);
    appWindow.askClose(true);
    appWindow.askClose(false);
    appWindow.sessionEnded('Rehearsal ended · not counted');
    assert.equal(appWindow.loading(), false);
    await appWindow.tick(free);
  };
  await reopenAt(1000);
  assert.equal(appWindow.loading(), true);
  at(9000);
  assert.equal(appWindow.loading(), true);
  appWindow.beat();
  assert.equal(appWindow.loading(), false);
  await reopenAt(20_000);
  at(29_999);
  assert.equal(appWindow.loading(), true);
  at(30_000);
  assert.equal(appWindow.loading(), false);
  assert.equal(opened.length, 2);
});

// The start's slow steps come before its page opens and asks, and a beat can land in between.
test('a window that beat after the session started but before its page asked to close is opened again', async () => {
  const { appWindow, opened, at } = setup();
  at(5000);
  appWindow.beat();
  at(8000);
  appWindow.askClose(true);
  assert.equal(appWindow.beat().close, true);
  appWindow.askClose(false);
  appWindow.sessionEnded('Rehearsal ended · not counted');
  await appWindow.tick(free);
  assert.equal(opened.length, 1);
});

test('a window opened again by hand during the session only gets the notice', async () => {
  const { appWindow, opened, at } = setup();
  appWindow.askClose(true);
  appWindow.askClose(false);
  at(60_000);
  appWindow.beat();
  appWindow.sessionEnded('Morning done early · re-check at 07:12');
  await appWindow.tick(free);
  assert.deepEqual(opened, []);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Morning done early · re-check at 07:12', close: false });
});

test('no window is opened while the alarm has the profile, and none later for that ending; the notice still waits', async () => {
  const { appWindow, opened } = setup();
  appWindow.askClose(true);
  appWindow.askClose(false);
  appWindow.sessionEnded('Rehearsal ended · not counted');
  await appWindow.tick(() => true);
  await appWindow.tick(free);
  assert.deepEqual(opened, []);
  assert.deepEqual(appWindow.beat(), { route: 'settings', notice: 'Rehearsal ended · not counted', close: false });
});

test('a rehearsal that ends just as a real morning starts never touches the alarm profile', async () => {
  const touched = [];
  const real = createSystem({ run: async (cmd) => (touched.push(cmd), { stdout: '[]' }), start: (cmd) => touched.push(cmd), lampPort: () => null });
  const appWindow = createAppWindow({ open: () => real.openApp() });
  const quiet = async () => {};
  // As the real one does, opening the page asks the app window to close until the profile is free.
  const openAlarmPage = async () => {
    appWindow.askClose(true);
    appWindow.askClose(false);
  };
  const system = { prepareAudio: quiet, openAlarmPage, lamp: quiet, keepAwake: () => {}, backupSound: () => {}, keepDisplayOn: () => {} };
  const onChange = (before, after) => {
    const notice = endNotice(before, after);
    if (notice) appWindow.sessionEnded(notice);
  };
  const alarm = new AlarmController({ system, store, clock: { now: () => new Date() }, vision: { warm: () => {}, release: () => {} }, volume: createVolumeKeeper({ system, store }), onChange });
  const rehearsal = await alarm.start('rehearsal', { ringsAt: new Date().toISOString() });
  await alarm.endRehearsal(rehearsal.startedAt);
  await alarm.start('morning');
  await appWindow.tick(() => isActive(alarm.current()));
  assert.deepEqual(touched, []);
  assert.equal(appWindow.beat().notice, 'Rehearsal ended · not counted');
  await alarm.stop(STOP_PHRASE);
});

test('a page asked for and a notice travel together, neither replacing the other', () => {
  const { appWindow } = setup();
  appWindow.sessionEnded('Rehearsal ended · not counted');
  appWindow.ask('test');
  assert.deepEqual(appWindow.beat(), { route: 'test', notice: 'Rehearsal ended · not counted', close: false });
  appWindow.ask('thoughts');
  appWindow.sessionEnded('Morning done early · re-check at 07:12');
  assert.deepEqual(appWindow.beat(), { route: 'thoughts', notice: 'Morning done early · re-check at 07:12', close: false });
});

test('a close asked for reaches the window with its next beat, once, alongside a page asked for', () => {
  const { appWindow } = setup();
  appWindow.ask('test');
  appWindow.askClose(true);
  assert.deepEqual(appWindow.beat(), { route: 'test', notice: null, close: true });
  assert.deepEqual(appWindow.beat(), { route: null, notice: null, close: false });
});

// The window opened once the profile is free must not close itself on its first beat.
test('a close no longer needed is not passed on', () => {
  const { appWindow } = setup();
  appWindow.askClose(true);
  appWindow.askClose(false);
  assert.deepEqual(appWindow.beat(), { route: null, notice: null, close: false });
});

test('a window that beat during the session only to be told to close is opened again when the session ends', async () => {
  const { appWindow, opened, at } = setup();
  appWindow.beat();
  at(60_000);
  appWindow.askClose(true);
  assert.equal(appWindow.beat().close, true);
  appWindow.askClose(false);
  appWindow.sessionEnded('Rehearsal ended · not counted');
  await appWindow.tick(free);
  assert.equal(opened.length, 1);
});

// A window in front beats every 10 s; Chrome slows a hidden one's beat to about once a minute.
// A hidden window's last beat can be from before the laptop slept, so its age says nothing: it gets the full minute.
test('the ask to close says how long the window may take to hear it: until its next beat, or a minute if hidden', () => {
  const { appWindow, at } = setup();
  assert.equal(appWindow.askClose(true), 0);
  appWindow.askClose(false);
  appWindow.beat(false);
  at(4000);
  assert.equal(appWindow.askClose(true), 11_000);
  appWindow.askClose(false);
  at(200_000);
  assert.equal(appWindow.askClose(true), 0);
  appWindow.askClose(false);
  appWindow.beat(true);
  at(234_000);
  assert.equal(appWindow.askClose(true), 65_000);
  appWindow.askClose(false);
  at(8 * 60 * 60_000);
  assert.equal(appWindow.askClose(true), 65_000);
  appWindow.askClose(false);
});

// The system asks for the close while it waits for the profile, and the window opened after is not told to close.
test('opening the app window asks an open one to close only until the profile is free', async () => {
  const closeAsked = async (beatWhileListing) => {
    const appWindow = createAppWindow({ open: async () => {} });
    const replies = [];
    const real = createSystem({
      run: async (cmd) => {
        if (cmd === 'powershell' && beatWhileListing) replies.push(appWindow.beat().close);
        return { stdout: '[]' };
      },
      start: () => {
        replies.push(appWindow.beat().close);
        return { once: () => {} };
      },
      lampPort: () => null,
      askAppToClose: appWindow.askClose,
    });
    real.openApp();
    await new Promise((resolve) => setImmediate(resolve));
    return replies;
  };
  assert.deepEqual(await closeAsked(true), [true, false]);
  assert.deepEqual(await closeAsked(false), [false]);
});
