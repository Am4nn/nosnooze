import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { logsWritten } from '../server/log.js';
import { chromePath, createSystem, escapeXml } from '../server/system.js';

function fakeChild(failure) {
  const child = new EventEmitter();
  child.kills = 0;
  child.kill = () => {
    child.kills += 1;
    child.emit('exit');
  };
  process.nextTick(() => (failure ? child.emit('error', failure) : child.emit('spawn')));
  return child;
}

const taskDir = mkdtempSync(join(tmpdir(), 'nosnooze-tasks-'));
// What the calls log lands in the temp folder, never in the real data.
process.env.DATA_DIR = taskDir;
after(() => rmSync(taskDir, { recursive: true, force: true }));

// What tasklist prints for the processes that are running, as CSV.
const taskRows = (processes) => [].concat(processes).map(({ ProcessId }) => `"chrome.exe","${ProcessId}","Console","1","90,000 K"`).join('\r\n');

function setup(lampPort = null, failure = null, chromeProcesses = []) {
  const ran = [];
  const started = [];
  const children = [];
  let time = 0;
  const system = createSystem({
    pause: async (ms) => (time += ms),
    elapsed: () => time,
    run: async (cmd, args) => {
      ran.push([cmd, ...args]);
      if (cmd === 'tasklist') return { stdout: taskRows(chromeProcesses) };
      return { stdout: cmd === 'powershell' ? JSON.stringify(chromeProcesses) : '0.80 False Speakers (Realtek)' };
    },
    start: (cmd, args, options) => {
      started.push([cmd, ...args]);
      started.at(-1).options = options;
      children.push(fakeChild(failure));
      return children.at(-1);
    },
    lampPort: () => lampPort,
    now: () => new Date(2026, 11, 2, 12, 0),
    sleepWatchMs: 20,
  });
  return { system, ran, started, children };
}

test('chromePath defaults to the Program Files install', () => {
  assert.equal(chromePath(), String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`);
});

test('openAlarmPage starts kiosk chrome with an absolute profile folder', async () => {
  const { system, started } = setup();
  await system.openAlarmPage();
  const [cmd, profile, ...rest] = started[0];
  assert.equal(cmd, chromePath());
  assert.match(profile, /^--user-data-dir=.*chrome-alarm$/);
  assert.ok(isAbsolute(profile.slice('--user-data-dir='.length)));
  assert.deepEqual(rest, ['--autoplay-policy=no-user-gesture-required', '--force_high_performance_gpu', '--kiosk', 'http://127.0.0.1:4748/alarm.html']);
});

test('prepareAudio sets the volume to the level it is given', async () => {
  const { system, ran } = setup();
  await system.prepareAudio(1);
  assert.match(ran[0][0], /nosnooze-helper\.exe$/);
  assert.deepEqual(ran[0].slice(1), ['volume', 'set', '1']);
});

test('restoreVolume puts back a level read earlier, muted again if it was', async () => {
  const { system, ran } = setup();
  await system.restoreVolume({ level: 0.12, muted: true });
  await system.restoreVolume({ level: 0.35, muted: false });
  assert.deepEqual(ran.map((call) => call.slice(1)), [['volume', 'set', '0.12', 'muted'], ['volume', 'set', '0.35']]);
});

test('screenOn asks the helper to turn the screen on', async () => {
  const { system, ran } = setup();
  await system.screenOn();
  assert.match(ran[0][0], /nosnooze-helper\.exe$/);
  assert.deepEqual(ran[0].slice(1), ['screen-on']);
});

test("readPowerLog reads Windows' sleeps and wakes since a moment", async () => {
  const { system, ran } = setup();
  await system.readPowerLog(new Date('2026-12-03T13:46:02.000Z'));
  const [cmd, ...args] = ran[0];
  assert.equal(cmd, 'wevtutil');
  assert.deepEqual([args[0], args[1], args[3]], ['qe', 'System', '/f:xml']);
  assert.match(args[2], /^\/q:.*EventID=42.*@SystemTime>='2026-12-03T13:46:02.000Z'/);
});

test('lamp switches the relay on the configured port', async () => {
  const { system, ran } = setup('COM5');
  await system.lamp(true);
  assert.deepEqual(ran[0].slice(1), ['relay', 'COM5', 'on']);
  await system.lamp(false);
  assert.deepEqual(ran[1].slice(1), ['relay', 'COM5', 'off']);
});

test('lamp does nothing without a port', async () => {
  const { system, ran } = setup(null);
  await system.lamp(true);
  assert.deepEqual(ran, []);
});

test('chrome is detached so it outlives the server', async () => {
  const { system, started } = setup();
  await system.openAlarmPage();
  assert.deepEqual(started[0].options, { detached: true });
});

test('openAlarmPage rejects when chrome cannot start', async () => {
  const { system } = setup(null, new Error('spawn ENOENT'));
  await assert.rejects(system.openAlarmPage(), /ENOENT/);
});

test('keepAwake starts an attached helper once and kills it on off', () => {
  const { system, started, children } = setup();
  system.keepAwake(true);
  system.keepAwake(true);
  assert.equal(started.length, 1);
  assert.deepEqual(started[0].slice(1), ['keepawake']);
  assert.deepEqual(started[0].options, { detached: false });
  system.keepAwake(false);
  system.keepAwake(false);
  assert.equal(children[0].kills, 1);
  system.keepAwake(true);
  assert.equal(started.length, 2);
});

test('keepDisplayOn holds the screen with its own attached helper, apart from keepAwake', () => {
  const { system, started, children } = setup();
  system.keepAwake(true);
  system.keepDisplayOn(true);
  system.keepDisplayOn(true);
  assert.equal(started.length, 2);
  assert.deepEqual(started[1].slice(1), ['display']);
  assert.deepEqual(started[1].options, { detached: false });
  system.keepDisplayOn(false);
  assert.equal(children[1].kills, 1);
  assert.equal(children[0].kills, 0);
});

test('keepAwake starts a new helper after the old one exits by itself', () => {
  const { system, started, children } = setup();
  system.keepAwake(true);
  children[0].emit('exit');
  system.keepAwake(true);
  assert.equal(started.length, 2);
});

test('keepAwake survives a spawn error and can retry', async () => {
  const { system, started } = setup(null, new Error('spawn ENOENT'));
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    system.keepAwake(true);
    await new Promise((resolve) => process.nextTick(resolve));
  } finally {
    console.error = original;
  }
  assert.match(logged[0], /ENOENT/);
  system.keepAwake(true);
  assert.equal(started.length, 2);
});

const taskXml = (call) => readFileSync(call[call.indexOf('/xml') + 1], 'utf16le');

test('syncTasks registers a wake-capable ring task five minutes before the alarm', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '23:30');
  const ring = ran.find((call) => call.includes(String.raw`NoSnooze\Ring`));
  assert.deepEqual(ring.slice(0, 6), ['schtasks', '/create', '/f', '/tn', String.raw`NoSnooze\Ring`, '/xml']);
  const xml = taskXml(ring);
  assert.match(xml, /<StartBoundary>2026-12-03T06:25:00<\/StartBoundary>/);
  for (const flag of ['WakeToRun>true', 'StartWhenAvailable>true', 'DisallowStartIfOnBatteries>false', 'StopIfGoingOnBatteries>false', 'LogonType>InteractiveToken', 'MultipleInstancesPolicy>IgnoreNew']) {
    assert.ok(xml.includes(flag), flag);
  }
  assert.match(xml, /<Command>.*NoSnooze\.exe<\/Command>\s*<Arguments>--ring<\/Arguments>/);
});

test('syncTasks leaves no placeholders behind', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '23:30');
  assert.ok(!taskXml(ran[0]).includes('{{'));
});

test('syncTasks lets the ring task run unlimited and restart on failure', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '23:30');
  const ring = taskXml(ran.find((call) => call.includes(String.raw`NoSnooze\Ring`)));
  assert.match(ring, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(ring, /<RestartOnFailure>\s*<Interval>PT1M<\/Interval>\s*<Count>3<\/Count>/);
});

test('syncTasks crosses midnight when the lead time does', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 0, 1), '23:30');
  assert.match(taskXml(ran[0]), /2026-12-02T23:56:00/);
});

const remindCall = (ran) => ran.find((call) => call.includes(String.raw`NoSnooze\Remind`) && call.includes('/create'));

test('syncTasks registers a one-shot reminder at the last reminder time before the alarm that notifies directly', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '22:15');
  const xml = taskXml(remindCall(ran));
  assert.match(xml, /<TimeTrigger>\s*<StartBoundary>2026-12-02T22:15:00<\/StartBoundary>/);
  assert.ok(!xml.includes('DaysInterval'));
  assert.match(xml, /<StartWhenAvailable>false<\/StartWhenAvailable>/);
  assert.match(xml, /<Command>.*nosnooze-helper\.exe<\/Command>/);
  assert.match(xml, /<Arguments>notify "NoSnooze" "Alarm 06:30 — keep laptop on, lid open, plugged in"<\/Arguments>/);
  assert.ok(!xml.includes('WakeToRun>true') && !xml.includes('{{'));
});

test("with Plan when you stand on and none written, the reminder also asks for tomorrow's plan", async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '22:15', true);
  assert.match(taskXml(remindCall(ran)), /<Arguments>notify "NoSnooze" "Alarm 06:30 — keep laptop on, lid open, plugged in\. Write tomorrow's plan in NoSnooze"<\/Arguments>/);
});

test('the reminder is on the same day as the alarm when its time is earlier, otherwise on the day before', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 23, 50), '23:30');
  assert.match(taskXml(remindCall(ran)), /StartBoundary>2026-12-03T23:30:00/);
  await system.syncTasks(new Date(2026, 11, 3, 23, 20), '23:30');
  assert.match(taskXml(remindCall(ran.slice(2))), /StartBoundary>2026-12-02T23:30:00/);
});

test('the reminder is skipped and removed when its moment has passed or nothing is armed', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '11:00');
  assert.equal(remindCall(ran), undefined);
  assert.deepEqual(ran.at(-1), ['schtasks', '/delete', '/f', '/tn', String.raw`NoSnooze\Remind`]);
  await system.syncTasks(null, '23:30');
  assert.equal(remindCall(ran), undefined);
});

test('syncTasks deletes the ring task when there is no next alarm', async () => {
  const { system, ran } = setup();
  await system.syncTasks(null, '23:30');
  assert.deepEqual(ran[0], ['schtasks', '/delete', '/f', '/tn', String.raw`NoSnooze\Ring`]);
});

test('syncTasks tolerates tasks that were already gone, and tells the call that is a normal answer, not a warning', async () => {
  const expected = [];
  const system = createSystem({
    run: async (cmd, args, options) => {
      expected.push(options.expected);
      throw Object.assign(new Error('Command failed'), { stderr: 'ERROR: The system cannot find the file specified.' });
    },
    start: () => {},
    lampPort: () => null,
    taskDir,
  });
  await system.syncTasks(null, '23:30');
  assert.equal(expected.length, 2);
  for (const answer of expected) {
    assert.equal(answer.test('ERROR: The system cannot find the file specified.'), true);
    assert.equal(answer.test('ERROR: Access is denied.'), false);
  }
});

test('escapeXml makes text safe for task definitions, ampersand first', () => {
  assert.equal(escapeXml('A & B <c> &amp;'), 'A &amp; B &lt;c&gt; &amp;amp;');
});

const profileDir = (name) => join(process.env.DATA_DIR ?? join(import.meta.dirname, '..', 'data'), name);

test('openAlarmPage first ends the browser on the alarm profile only, whose helpers end with it, then launches', async () => {
  const alarm = profileDir('chrome-alarm');
  const { system, ran, started } = setup(null, null, [
    { ProcessId: 11, CommandLine: `"chrome.exe" --app=http://127.0.0.1:4748/app.html#/test --user-data-dir="${alarm}"` },
    { ProcessId: 12, CommandLine: `chrome.exe --type=renderer --user-data-dir=${alarm} --lang=en` },
    { ProcessId: 17, CommandLine: `"chrome.exe" --type=gpu-process "--user-data-dir=${alarm}"` },
    { ProcessId: 13, CommandLine: `chrome.exe --user-data-dir=${alarm}-other` },
    { ProcessId: 14, CommandLine: `chrome.exe --user-data-dir=${profileDir('chrome-app')}` },
    { ProcessId: 15, CommandLine: 'chrome.exe --profile-directory=Default' },
    { ProcessId: 16, CommandLine: null },
  ]);
  await system.openAlarmPage();
  const killed = ran.filter((call) => call[0] === 'taskkill');
  assert.deepEqual(killed, [['taskkill', '/PID', '11'], ['taskkill', '/F', '/T', '/PID', '11']]);
  assert.equal(started.length, 1);
});

test('openAlarmPage copes with a single process object', async () => {
  const { system, ran } = setup(null, null, { ProcessId: 21, CommandLine: `chrome.exe --user-data-dir=${profileDir('chrome-alarm')}` });
  await system.openAlarmPage();
  assert.deepEqual(ran.filter((call) => call[0] === 'taskkill'), [['taskkill', '/PID', '21'], ['taskkill', '/F', '/T', '/PID', '21']]);
});

// The first listing finds the browser on the alarm profile, unless there is `none`; each look after finds it still running
// while `present(look, ran)` says so, a look takes `lookMs`, and `lookFails(look)` makes one fail. Each step of the wait
// is noted in order with the window's launch.
async function closing({ present = () => true, none = false, onProfile = () => true, oldPageCloses = false, appWindowMs = 0, lookMs = 0, lookFails = () => false } = {}) {
  await logsWritten();
  rmSync(join(taskDir, 'logs'), { recursive: true, force: true });
  const alarm = profileDir('chrome-alarm');
  let looks = 0;
  let listings = 0;
  let time = 0;
  const ran = [];
  const steps = [];
  const asked = [];
  const system = createSystem({
    run: async (cmd, args) => {
      ran.push([cmd, ...args]);
      // Listed again before anything is ended; `onProfile(listing)` says whether process 41 is still the alarm's browser.
      if (cmd === 'powershell') {
        const listing = listings++;
        return { stdout: none ? '' : JSON.stringify([{ ProcessId: 41, CommandLine: onProfile(listing) ? `chrome.exe --user-data-dir=${alarm}` : 'conhost.exe 0xffffffff' }]) };
      }
      if (cmd === 'tasklist') {
        const look = looks++;
        time += lookMs;
        if (lookFails(look)) throw new Error('tasklist failed');
        return { stdout: present(look, ran) ? taskRows({ ProcessId: 41 }) : 'INFO: No tasks are running which match the specified criteria.' };
      }
      steps.push(args.join(' '));
      return { stdout: '' };
    },
    start: () => (steps.push('launch'), fakeChild()),
    lampPort: () => null,
    askAppToClose: (close) => (asked.push(close), close ? appWindowMs : 0),
    elapsed: () => time,
    pause: async (ms) => {
      steps.push(ms);
      time += ms;
    },
  });
  await system.openAlarmPage(oldPageCloses);
  return { steps, asked, ran, freed: (await systemLines('profile freed')).map((line) => [line.level, line.how]) };
}
const polls = (count) => Array(count).fill(500);
const sentPolite = (ran) => ran.some((call) => call[0] === 'taskkill');

// Forced, Chrome left the laptop's camera unreadable for up to two minutes, and the app window ignores a polite close.
test('an alarm page that closes itself within 15 s is never asked or forced, and the page opens at once', async () => {
  const { steps, asked, ran, freed } = await closing({ oldPageCloses: true, present: (look) => look < 3 });
  assert.deepEqual(steps, [...polls(4), 'launch']);
  assert.deepEqual(asked, [true, false]);
  assert.deepEqual(freed, [['info', 'closed itself']]);
  // Only the first look reads every command line; the rest ask after the one process.
  assert.equal(ran.filter((call) => call[0] === 'powershell').length, 1);
  assert.deepEqual(ran[1], ['tasklist', '/FI', 'PID eq 41', '/NH', '/FO', 'CSV']);
});

test('a browser still there after 15 s is asked to close, and once it has the page opens at once', async () => {
  const { steps, freed } = await closing({ oldPageCloses: true, present: (look, ran) => !sentPolite(ran) || look < 31 });
  assert.deepEqual(steps, [...polls(30), '/PID 41', ...polls(2), 'launch']);
  assert.deepEqual(freed, [['info', 'closed politely']]);
});

test('a browser that ignores the polite close for 5 s is forced, and the camera gets 10 s before the page opens', async () => {
  const { steps, asked, freed } = await closing({ oldPageCloses: true });
  assert.deepEqual(steps, [...polls(30), '/PID 41', ...polls(10), '/F /T /PID 41', 10_000, 'launch']);
  assert.deepEqual(asked, [true, false]);
  assert.deepEqual(freed, [['warn', 'forced']]);
});

test('with no browser on the alarm profile the page opens at once', async () => {
  const { steps, asked, freed } = await closing({ none: true, oldPageCloses: true, appWindowMs: 65_000 });
  assert.deepEqual(steps, ['launch']);
  assert.deepEqual(asked, [true, false]);
  assert.deepEqual(freed, []);
});

// A page found silent closes nothing itself, so waiting for it would only delay the new one.
test('a page that does not close itself, with no app window to hear the ask, is asked to close at once', async () => {
  const { steps } = await closing();
  assert.deepEqual(steps, ['/PID 41', ...polls(10), '/F /T /PID 41', 10_000, 'launch']);
});

// Chrome slows a hidden window's beat to about once a minute, so it hears the ask that late.
test('an app window gets as long as it says it needs to hear the ask and close', async () => {
  const { steps, freed } = await closing({ appWindowMs: 65_000, present: (look) => look < 100 });
  assert.deepEqual(steps, [...polls(101), 'launch']);
  assert.deepEqual(freed, [['info', 'closed itself']]);
});

test('the time a look takes counts toward the wait', async () => {
  const { steps } = await closing({ oldPageCloses: true, lookMs: 1000 });
  assert.deepEqual(steps, [...polls(10), '/PID 41', ...polls(4), '/F /T /PID 41', 10_000, 'launch']);
});

test('a look that fails counts as the browser still running, and the wait goes on', async () => {
  const { steps, freed } = await closing({ oldPageCloses: true, present: (look) => look < 3, lookFails: (look) => look === 3 });
  assert.deepEqual(steps, [...polls(5), 'launch']);
  assert.deepEqual(freed, [['info', 'closed itself']]);
});

// Windows reuses process ids, and the look twice a second only asks after the id: whatever has it now is never ended
// unless it is still the alarm's browser.
test('a process that took the browser\'s id is never asked to close or forced', async () => {
  const beforeAsking = await closing({ oldPageCloses: true, onProfile: (listing) => listing < 1 });
  assert.deepEqual(beforeAsking.steps, [...polls(30), 'launch']);
  assert.deepEqual(beforeAsking.freed, [['info', 'closed itself']]);
  const beforeForcing = await closing({ oldPageCloses: true, onProfile: (listing) => listing < 2 });
  assert.deepEqual(beforeForcing.steps, [...polls(30), '/PID 41', ...polls(10), 'launch']);
  assert.deepEqual(beforeForcing.freed, [['info', 'closed politely']]);
});

// Two at once would each close what the other just opened, and the first to finish would drop the other's ask.
function opener() {
  const order = [];
  const system = createSystem({
    run: async (cmd) => (order.push(cmd), { stdout: '' }),
    start: (cmd, args) => (order.push(args.includes('--kiosk') ? 'alarm page' : args.some((arg) => arg.includes('alarm.html')) ? 'alarm window' : 'app window'), fakeChild()),
    lampPort: () => null,
    askAppToClose: (close) => (order.push(`ask ${close}`), 0),
  });
  return { system, order };
}

test('windows on the alarm profile open one at a time, each asking the app window to close for its own wait only', async () => {
  const { system, order } = opener();
  await Promise.all([system.openApp(), system.openAlarmPage(true)]);
  assert.deepEqual(order, ['ask true', 'powershell', 'ask false', 'app window', 'ask true', 'powershell', 'ask false', 'alarm page']);
});

// Opening again would only close the alarm page that has just opened.
test('an open that waited behind one which launched an alarm page is dropped', async () => {
  const { system, order } = opener();
  await Promise.all([system.openAlarmWindow(true), system.openAlarmPage(false), system.openApp()]);
  assert.deepEqual(order, ['ask true', 'powershell', 'ask false', 'alarm window']);
  await system.openAlarmPage(true);
  assert.equal(order.at(-1), 'alarm page');
});

test('openAlarmPage ends nothing when no chrome is running', async () => {
  const { system, ran } = setup();
  await system.openAlarmPage();
  assert.equal(ran.filter((call) => call[0] === 'taskkill').length, 0);
});

test('openAlarmPage still launches when listing chrome fails', async () => {
  const started = [];
  const system = createSystem({
    run: async () => { throw new Error('powershell missing'); },
    start: (cmd, args) => { started.push(cmd); return fakeChild(); },
    lampPort: () => null,
  });
  await system.openAlarmPage();
  assert.equal(started.length, 1);
});

test('readVolume returns the helper output', async () => {
  const { system, ran } = setup();
  assert.equal(await system.readVolume(), '0.80 False Speakers (Realtek)');
  assert.deepEqual(ran[0].slice(1), ['volume', 'get']);
});

test('sleepTest clears any old test task, registers a short-lived wake-only one, then sleeps via the helper', async () => {
  const { system, ran, started } = setup();
  assert.deepEqual(await system.sleepTest(), { startedAt: new Date(2026, 11, 2, 12, 0), taskAt: new Date(2026, 11, 2, 12, 2) });
  assert.deepEqual(ran[0], ['schtasks', '/delete', '/f', '/tn', String.raw`NoSnooze\SleepTest`]);
  assert.deepEqual(ran[1].slice(1, 4), ['/create', '/f', '/tn']);
  assert.equal(ran[1][4], String.raw`NoSnooze\SleepTest`);
  const xml = readFileSync(ran[1][6], 'utf16le');
  assert.match(xml, /<StartBoundary>2026-12-02T12:02:00<\/StartBoundary><EndBoundary>2026-12-02T12:07:00<\/EndBoundary>/);
  assert.match(xml, /<WakeToRun>true<\/WakeToRun>/);
  assert.match(xml, /<Command>.*nosnooze-helper\.exe<\/Command>\s*<Arguments>screen-on "NoSnooze" "[^"]+"<\/Arguments>/);
  assert.doesNotMatch(xml, /--ring/);
  assert.match(started[0][0], /nosnooze-helper\.exe$/);
  assert.deepEqual(started[0].slice(1, 2), ['sleep']);
  assert.deepEqual(started[0].options, { detached: true });
});

test("the sleep test's task time is on the minute, which is when its timer wakes the laptop", async () => {
  const system = createSystem({ run: async () => ({ stdout: '' }), start: () => fakeChild(), lampPort: () => null, now: () => new Date(2026, 11, 2, 12, 0, 59), sleepWatchMs: 20, taskDir });
  assert.deepEqual((await system.sleepTest()).taskAt, new Date(2026, 11, 2, 12, 2));
});

test('the ring task has no end boundary', async () => {
  const { system, ran } = setup();
  await system.syncTasks(new Date(2026, 11, 3, 6, 30), '23:30');
  assert.doesNotMatch(readFileSync(ran[0][6], 'utf16le'), /EndBoundary/);
});

test('sleepTest removes its task and rejects when the helper fails right away', async () => {
  const ran = [];
  const system = createSystem({
    run: async (cmd, args) => { ran.push([cmd, ...args]); },
    start: () => {
      const child = fakeChild();
      child.once('spawn', () => setTimeout(() => child.emit('exit', 1), 5));
      return child;
    },
    lampPort: () => null,
    now: () => new Date(2026, 11, 2, 12, 0),
    sleepWatchMs: 1000,
    taskDir,
  });
  await assert.rejects(system.sleepTest(), /could not be put to sleep/);
  assert.deepEqual(ran.at(-1), ['schtasks', '/delete', '/f', '/tn', String.raw`NoSnooze\SleepTest`]);
});

test('openAlarmPage matches a profile path with spaces that chrome quotes as a whole argument', async () => {
  const alarm = profileDir('chrome-alarm');
  const { system, ran } = setup(null, null, [
    { ProcessId: 31, CommandLine: `chrome.exe "--user-data-dir=${alarm}" --kiosk` },
    { ProcessId: 32, CommandLine: `chrome.exe "--user-data-dir=${alarm}x" --kiosk` },
  ]);
  await system.openAlarmPage();
  assert.deepEqual(ran.filter((call) => call[0] === 'taskkill'), [['taskkill', '/PID', '31'], ['taskkill', '/F', '/T', '/PID', '31']]);
});

test('sleepTest does not suspend when the task cannot be registered', async () => {
  const started = [];
  const system = createSystem({
    run: async () => { throw new Error('schtasks failed'); },
    start: (cmd) => { started.push(cmd); return fakeChild(); },
    lampPort: () => null,
    now: () => new Date(2026, 11, 2, 12, 0),
    taskDir,
  });
  await assert.rejects(system.sleepTest(), /schtasks failed/);
  assert.deepEqual(started, []);
});

test('listPorts reads the serial port names the helper prints', async () => {
  const ran = [];
  const system = createSystem({ run: async (cmd, args) => { ran.push(args); return { stdout: 'COM3\r\nCOM10\r\n\r\n' }; }, lampPort: () => null });
  assert.deepEqual(await system.listPorts(), ['COM3', 'COM10']);
  assert.deepEqual(ran, [['ports']]);
});

test('openFolder shows the folder in the Windows Explorer, detached', async () => {
  const { system, started } = setup();
  await system.openFolder(String.raw`C:\data\songs`);
  assert.deepEqual(started[0].slice(0, 2), [join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'explorer.exe'), String.raw`C:\data\songs`]);
  assert.deepEqual(started[0].options, { detached: true, visible: true });
});

test('openApp closes the alarm profile, then opens the app window on Settings with the same flags as the launcher', async () => {
  const alarm = profileDir('chrome-alarm');
  const { system, ran, started } = setup(null, null, [{ ProcessId: 31, CommandLine: `chrome.exe --kiosk --user-data-dir=${alarm}` }]);
  await system.openApp();
  assert.deepEqual(ran.filter((call) => call[0] === 'taskkill'), [['taskkill', '/PID', '31'], ['taskkill', '/F', '/T', '/PID', '31']]);
  const [cmd, profile, ...rest] = started[0];
  assert.equal(cmd, chromePath());
  assert.match(profile, /^--user-data-dir=.*chrome-alarm$/);
  assert.deepEqual(rest, ['--autoplay-policy=no-user-gesture-required', '--force_high_performance_gpu', '--app=http://127.0.0.1:4748/app.html#/settings', '--window-size=1116,807']);
  assert.deepEqual(started[0].options, { detached: true });
});

test('openAlarmWindow closes the alarm profile, then opens the alarm page in a normal window the size of the app window', async () => {
  const alarm = profileDir('chrome-alarm');
  const { system, ran, started } = setup(null, null, [{ ProcessId: 41, CommandLine: `chrome.exe --kiosk --user-data-dir=${alarm}` }]);
  await system.openAlarmWindow();
  assert.deepEqual(ran.filter((call) => call[0] === 'taskkill'), [['taskkill', '/PID', '41'], ['taskkill', '/F', '/T', '/PID', '41']]);
  const [cmd, profile, ...rest] = started[0];
  assert.equal(cmd, chromePath());
  assert.match(profile, /^--user-data-dir=.*chrome-alarm$/);
  assert.deepEqual(rest, ['--autoplay-policy=no-user-gesture-required', '--force_high_performance_gpu', '--app=http://127.0.0.1:4748/alarm.html', '--window-size=1116,807']);
  assert.deepEqual(started[0].options, { detached: true });
});

test('readMemory reads free physical memory and commit from the helper, in whole MB', async () => {
  const ran = [];
  const system = createSystem({ run: async (cmd, args) => (ran.push(args), { stdout: '2048 6144\r\n' }), lampPort: () => null });
  assert.deepEqual(await system.readMemory(), { physMB: 2048, commitMB: 6144 });
  assert.deepEqual(ran, [['memory']]);
  const garbled = createSystem({ run: async () => ({ stdout: 'usage: volume set' }), lampPort: () => null });
  await assert.rejects(garbled.readMemory(), /memory/);
});

const spawnError = () => Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN', syscall: 'spawn' });
async function systemLines(event) {
  await logsWritten();
  const dir = join(taskDir, 'logs');
  return (existsSync(dir) ? readdirSync(dir) : []).flatMap((name) => readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))).filter((line) => line.area === 'system' && line.event === event);
}

test('the first helper that cannot start logs how much memory is left, once; a helper that fails once running does not', async () => {
  rmSync(join(taskDir, 'logs'), { recursive: true, force: true });
  let fail = Object.assign(new Error('Command failed'), { code: 1 });
  const system = createSystem({
    run: async (cmd, args) => {
      if (args[0] === 'memory') return { stdout: '512 900' };
      throw fail;
    },
    start: () => fakeChild(spawnError()),
    lampPort: () => null,
  });
  await assert.rejects(system.screenOn());
  assert.deepEqual(await systemLines('memory'), []);
  fail = spawnError();
  await assert.rejects(system.screenOn());
  await assert.rejects(system.prepareAudio(1));
  system.keepAwake(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual((await systemLines('memory')).map(({ physMB, commitMB }) => ({ physMB, commitMB })), [{ physMB: 512, commitMB: 900 }]);
});

test('a helper that cannot start still logs the free physical memory when the helper cannot read it either', async () => {
  rmSync(join(taskDir, 'logs'), { recursive: true, force: true });
  const system = createSystem({ run: async () => { throw spawnError(); }, lampPort: () => null });
  await assert.rejects(system.screenOn());
  await new Promise((resolve) => setImmediate(resolve));
  const [line] = await systemLines('memory');
  assert.ok(Number.isInteger(line.physMB) && line.physMB > 0);
  assert.equal(line.commitMB, null);
});
