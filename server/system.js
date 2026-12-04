import { execFile, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { log } from './log.js';
import { WAKE_LEAD_MS } from './schedule.js';
import { powerLogQuery } from './sleep-test.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const helper = join(root, 'windows', 'nosnooze-helper.exe');
const launcher = join(root, 'windows', 'NoSnooze.exe');
const ORIGIN = 'http://127.0.0.1:4748';
const ALARM_URL = `${ORIGIN}/alarm.html`;
const APP_URL = `${ORIGIN}/app.html#/settings`;
// The same size the launcher opens it at: Windows counts invisible borders and the title bar, which leaves the 1100×768 page area.
const APP_WINDOW_SIZE = '1116,807';
// The pose models run on the GPU, and on a laptop with two Chrome picks the slower built-in one unless told: there the
// YOLO11 tracker managed about 11 poses a second next to the camera, and 24 on the discrete GPU.
const HIGH_PERFORMANCE_GPU = '--force_high_performance_gpu';
// From the Windows folder, so an explorer.exe placed earlier on the path is never the one started.
const explorer = () => join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'explorer.exe');
export const chromePath = () => String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`;

// A hung helper must not hang the alarm start that is waiting for it.
const HELPER_TIMEOUT_MS = 15_000;
const execFileAsync = promisify(execFile);
const MAX_LOGGED_STDERR = 500;
const MB = 1024 * 1024;
// Every call to Windows is logged with how it ended. Paths go by their last part, since the user's folder carries their name.
const lastPart = (text) => text.replace(/[A-Za-z]:\\.*\\/, '');
const callOf = (cmd, args) => ({ cmd: lastPart(cmd), args: args.map(lastPart) });
const msSince = (startedAt) => Math.round(performance.now() - startedAt);
// A failure whose error output matches `expected` is a normal answer, such as a task that is not there, so it is logged
// as info; every other failure is a warning. A `quiet` call, one looked at twice a second, is logged only when it fails.
export const defaultRun = async (cmd, args, { expected, quiet } = {}) => {
  const startedAt = performance.now();
  try {
    const result = await execFileAsync(cmd, args, { windowsHide: true, timeout: HELPER_TIMEOUT_MS });
    if (!quiet) log.info('system', 'run', { ...callOf(cmd, args), exit: 0, ms: msSince(startedAt) });
    return result;
  } catch (error) {
    const stderr = error.stderr?.trim().slice(0, MAX_LOGGED_STDERR) || undefined;
    (expected?.test(stderr ?? '') ? log.info : log.warn)('system', 'run', { ...callOf(cmd, args), exit: error.code ?? error.signal, ms: msSince(startedAt), stderr });
    throw error;
  }
};
// Chrome must outlive a server restart; the keep-awake helper must not, so it stays attached and exits when its stdin closes.
const defaultStart = (cmd, args, { detached, visible = false }) => {
  const child = spawn(cmd, args, { windowsHide: !visible, detached, stdio: [detached ? 'ignore' : 'pipe', 'ignore', 'ignore'] });
  if (detached) child.unref();
  const startedAt = performance.now();
  const call = callOf(cmd, args);
  log.info('system', 'start', call);
  child.once('error', (error) => log.warn('system', 'start failed', { ...call, error: error.message }));
  child.once('exit', (code, signal) => (code ? log.warn : log.info)('system', 'exit', { ...call, exit: code ?? signal, ms: msSince(startedAt) }));
  return child;
};

const spawned = (child) => new Promise((resolve, reject) => {
  child.once('spawn', resolve);
  child.once('error', reject);
});

const pad = (n) => String(n).padStart(2, '0');
// The sleep test wakes the laptop this long after it sleeps, as Test tonight tells them.
const SLEEP_TEST_WAKE_MS = 2 * 60_000;
// A wake test that never fired must not fire later and pass for a real one.
const SLEEP_TEST_LIFETIME_MS = 5 * 60_000;
const SLEEP_FAILURE_WINDOW_MS = 3000;
// A window on the alarm's profile that is about to close itself gets this long, then this long once Windows asks it to;
// looked for this often. A camera that Chrome held when it was forced gets this long to come back before the next window
// wants it.
const SELF_CLOSE_MS = 15_000;
const POLITE_CLOSE_MS = 5000;
const CLOSE_POLL_MS = 500;
const CAMERA_RECOVERY_MS = 10_000;

export const localStamp = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`;
export const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The last time the reminder time of day occurs before the alarm, i.e. tonight's reminder for tomorrow's alarm.
function reminderMoment(alarmAt, reminderTime) {
  const [hours, minutes] = reminderTime.split(':').map(Number);
  const moment = new Date(alarmAt.getFullYear(), alarmAt.getMonth(), alarmAt.getDate(), hours, minutes);
  if (moment >= alarmAt) moment.setDate(moment.getDate() - 1);
  return moment;
}

// Chrome resolves a relative profile path against its own working folder, so it must be absolute.
const alarmProfile = () => resolve(process.env.DATA_DIR ?? join(root, 'data'), 'chrome-alarm');

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Chrome's command line quotes either the value or, when the path has spaces, the whole argument.
const profileFlag = (profile) => new RegExp(`--user-data-dir="?${escapeRegex(profile)}"?(\\s|$)`, 'i');
// What schtasks says when there is no task of that name to delete.
const TASK_ABSENT = /cannot find/i;

export function createSystem({ run = defaultRun, start = defaultStart, lampPort, askAppToClose = () => 0, now = () => new Date(), elapsed = () => performance.now(), pause = (ms) => new Promise((done) => setTimeout(done, ms)), sleepWatchMs = SLEEP_FAILURE_WINDOW_MS, taskDir = join(resolve(process.env.DATA_DIR ?? join(root, 'data')), 'tasks') }) {
  // Free memory in whole MB: physical, and the commit Windows can still hand out before it refuses to start anything.
  const readMemory = async () => {
    const [physMB, commitMB] = (await runHelper(['memory'])).stdout.trim().split(/\s+/).map(Number);
    if (![physMB, commitMB].every(Number.isInteger)) throw new Error('the helper gave no memory reading');
    return { physMB, commitMB };
  };
  // A helper that cannot even start often means the laptop is out of memory, so the first time one fails that way the log
  // says how much is left: from the helper if it can, or the physical memory alone.
  let spawnFailed = false;
  const noteFailure = (error) => {
    if (spawnFailed || !error.syscall?.startsWith('spawn')) return;
    spawnFailed = true;
    readMemory().catch(() => ({ physMB: Math.round(freemem() / MB), commitMB: null })).then((memory) => log.info('system', 'memory', memory));
  };
  const runHelper = (args) => run(helper, args).catch((error) => {
    noteFailure(error);
    throw error;
  });
  // A power request lasts as long as the helper holding it runs.
  const hold = (command) => {
    let child = null;
    return (on) => {
      if (on && !child) {
        const held = start(helper, [command], { detached: false });
        const forget = () => { if (child === held) child = null; };
        held.once('error', (error) => {
          console.error(`${command} failed:`, error.message);
          noteFailure(error);
          forget();
        });
        held.once('exit', forget);
        child = held;
      }
      if (!on && child) {
        child.kill();
        child = null;
      }
    };
  };
  // schtasks reads the definition from a file, so it is written out with the encoding Task Scheduler expects.
  const register = async (name, template, startAt, command, argument, endAt = null) => {
    const xml = readFileSync(join(root, 'windows', template), 'utf8')
      .replace('{{START}}', () => startAt)
      .replace('{{END}}', () => (endAt ? `<EndBoundary>${endAt}</EndBoundary>` : ''))
      .replace('{{COMMAND}}', () => escapeXml(command))
      .replace('{{ARGUMENTS}}', () => escapeXml(argument));
    mkdirSync(taskDir, { recursive: true });
    const file = join(taskDir, `${name}.xml`);
    writeFileSync(file, `﻿${xml}`, 'utf16le');
    await run('schtasks', ['/create', '/f', '/tn', `NoSnooze\\${name}`, '/xml', file]);
    log.info('arming', 'task registered', { task: name, startAt });
  };
  // Only processes started with exactly this profile folder are ended, never the everyday Chrome. Of those only the browser
  // itself, the one without a --type= flag: /T ends its helpers with it, so ending them as well would only fail.
  const browsersOnProfile = async (profile) => {
    const { stdout } = await run('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"]);
    const ours = profileFlag(profile);
    return [].concat(stdout.trim() ? JSON.parse(stdout) : []).filter(({ CommandLine: line }) => ours.test(line ?? '') && !line.includes('--type=')).map((proc) => String(proc.ProcessId));
  };
  // Light enough to ask twice a second: whether that one process still runs. A look that fails counts as still running.
  const isRunning = (pid) => run('tasklist', ['/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'], { quiet: true }).then(({ stdout }) => stdout.includes(`"${pid}"`), () => true);
  // Those of `pids` still running once `limitMs` has passed, or none.
  const runningAfter = async (pids, limitMs) => {
    const until = elapsed() + limitMs;
    let left = pids;
    while (left.length && elapsed() < until) {
      await pause(CLOSE_POLL_MS);
      const running = await Promise.all(left.map(isRunning));
      left = left.filter((pid, index) => running[index]);
    }
    return left;
  };
  // Ended by force, Chrome left the laptop's camera unreadable for up to two minutes, and the app window ignores Windows
  // asking it to close. So a window on the profile that is about to close itself is left to: the app window is told to on
  // its heartbeat, and the alarm page closes itself once it is done or has its answer. Only one that stays is asked, and
  // only one that stays even then is forced, and the camera gets time to recover before the next window.
  const freeProfile = async (profile, selfCloseMs) => {
    const startedAt = elapsed();
    const freed = (how) => (how === 'forced' ? log.warn : log.info)('system', 'profile freed', { how, ms: Math.round(elapsed() - startedAt) });
    // Windows reuses process ids, and the look twice a second only asks after the id, so before anything is ended the
    // profile is listed again: only a browser still on it is ever ended.
    const stillOnProfile = async (pids) => {
      const listed = await browsersOnProfile(profile);
      return pids.filter((pid) => listed.includes(pid));
    };
    let left = await browsersOnProfile(profile);
    if (!left.length) return;
    left = await runningAfter(left, selfCloseMs);
    if (left.length) left = await stillOnProfile(left);
    if (!left.length) return freed('closed itself');
    await Promise.all(left.map((pid) => run('taskkill', ['/PID', pid]).catch(() => {})));
    left = await runningAfter(left, POLITE_CLOSE_MS);
    if (left.length) left = await stillOnProfile(left);
    if (!left.length) return freed('closed politely');
    await Promise.all(left.map((pid) => run('taskkill', ['/F', '/T', '/PID', pid]).catch(() => {})));
    freed('forced');
    await pause(CAMERA_RECOVERY_MS);
  };
  // A profile that is already running ignores new launch flags such as --kiosk and --autoplay-policy, so a window left open on
  // it (the app window shares it, so the camera grant there is the one the alarm uses) is closed first. `oldPageCloses`
  // says the alarm page there closes itself; the app window says itself how long it needs. The ask to close ends with the
  // wait, so the window opened next is not told to close. One window opens at a time: two at once would each close what
  // the other just opened, and one that waited while an alarm page opened is dropped, as it would only close that page.
  // Failing to tidy up must not stop the window from opening.
  let profileFree = Promise.resolve();
  let alarmPagesOpened = 0;
  const openOnAlarmProfile = (flags, oldPageCloses) => {
    const openedBefore = alarmPagesOpened;
    const opening = profileFree.then(async () => {
      if (alarmPagesOpened > openedBefore) return log.info('system', 'open dropped');
      const profile = alarmProfile();
      const appWindowMs = askAppToClose(true);
      await freeProfile(profile, Math.max(appWindowMs, oldPageCloses ? SELF_CLOSE_MS : 0)).catch(() => {});
      askAppToClose(false);
      await spawned(start(chromePath(), [`--user-data-dir=${profile}`, '--autoplay-policy=no-user-gesture-required', HIGH_PERFORMANCE_GPU, ...flags], { detached: true }));
      if (flags.some((flag) => flag.includes(ALARM_URL))) alarmPagesOpened += 1;
    });
    profileFree = opening.catch(() => {});
    return opening;
  };
  const deleteTask = (name) => run('schtasks', ['/delete', '/f', '/tn', `NoSnooze\\${name}`], { expected: TASK_ABSENT }).then(() => log.info('arming', 'task deleted', { task: name }), () => {});
  return {
    // Ring fires five minutes early so the laptop is awake and the server is up before the morning's warm-up. The reminder is a one-shot
    // notification, so nothing has to be running for it. A task being absent is the normal case, so a failed delete is not an error.
    syncTasks: async (nextAt, reminderTime, asksForPlan) => {
      const remindAt = nextAt && reminderMoment(nextAt, reminderTime);
      if (nextAt) await register('Ring', 'task-ring.xml', localStamp(new Date(nextAt.getTime() - WAKE_LEAD_MS)), launcher, '--ring');
      else await deleteTask('Ring');
      if (remindAt > now()) {
        const text = `Alarm ${pad(nextAt.getHours())}:${pad(nextAt.getMinutes())} \u2014 keep laptop on, lid open, plugged in${asksForPlan ? ". Write tomorrow's plan in NoSnooze" : ''}`;
        await register('Remind', 'task-remind.xml', localStamp(remindAt), helper, `notify "NoSnooze" "${text}"`);
      } else await deleteTask('Remind');
    },
    prepareAudio: (level) => runHelper(['volume', 'set', String(level)]),
    restoreVolume: ({ level, muted }) => runHelper(['volume', 'set', String(level), ...(muted ? ['muted'] : [])]),
    screenOn: () => runHelper(['screen-on']),
    readPowerLog: async (since) => (await run('wevtutil', ['qe', 'System', `/q:${powerLogQuery(since)}`, '/f:xml'])).stdout,
    openAlarmPage: (oldPageCloses) => openOnAlarmProfile(['--kiosk', ALARM_URL], oldPageCloses),
    // The re-check first looks from a normal window the size of the app's; only finding them back in bed, or no answer in
    // time, takes the screen.
    openAlarmWindow: (oldPageCloses) => openOnAlarmProfile([`--app=${ALARM_URL}`, `--window-size=${APP_WINDOW_SIZE}`], oldPageCloses),
    readVolume: async () => (await runHelper(['volume', 'get'])).stdout,
    readMemory,
    listPorts: async () => (await runHelper(['ports'])).stdout.split(/\r?\n/).filter(Boolean),
    // Explorer is the one window the user asked to see; started hidden it would open invisibly.
    openFolder: (dir) => spawned(start(explorer(), [dir], { detached: true, visible: true })),
    // After practice or an early check-in the alarm screen gives way to the app window, opened fresh so it is never a kiosk.
    // The alarm page closes itself a few seconds after its session ends.
    openApp: () => openOnAlarmProfile([`--app=${APP_URL}`, `--window-size=${APP_WINDOW_SIZE}`], true),
    // The wake test turns the screen on the way the morning does and shows a notification, so it can never start the alarm.
    // Sleeping runs detached because the helper blocks until the laptop wakes. The task starts on the minute, which is when
    // its timer wakes the laptop.
    sleepTest: async () => {
      await deleteTask('SleepTest');
      const startedAt = now();
      const taskAt = new Date(startedAt.getTime() + SLEEP_TEST_WAKE_MS);
      taskAt.setSeconds(0, 0);
      await register('SleepTest', 'task-ring.xml', localStamp(taskAt), helper, 'screen-on "NoSnooze" "Sleep test done. The result is in Test tonight."', localStamp(new Date(taskAt.getTime() + SLEEP_TEST_LIFETIME_MS)));
      const sleeper = start(helper, ['sleep'], { detached: true });
      await spawned(sleeper);
      // Suspend blocks until the laptop wakes, so only an early failure is visible. Without it the task would claim a wake that never needed one.
      const failedEarly = await new Promise((done) => {
        const timer = setTimeout(() => done(false), sleepWatchMs);
        sleeper.once('exit', (code) => {
          clearTimeout(timer);
          done(code !== 0);
        });
      });
      if (failedEarly) {
        await deleteTask('SleepTest');
        throw new Error('The laptop could not be put to sleep');
      }
      return { startedAt, taskAt };
    },
    keepAwake: hold('keepawake'),
    // A screen that turns itself off would hide the alarm they have to answer, so it stays on while the alarm rings.
    keepDisplayOn: hold('display'),
    // Loud enough to wake someone when the alarm page is not running.
    backupSound: hold('alarm-sound'),
    lamp: async (on) => {
      const port = lampPort();
      if (port) await runHelper(['relay', port, on ? 'on' : 'off']);
    },
  };
}
