import { execFile, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { WAKE_LEAD_MS } from './schedule.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const helper = join(root, 'windows', 'nosnooze-helper.exe');
const launcher = join(root, 'windows', 'NoSnooze.exe');
const ORIGIN = 'http://127.0.0.1:4748';
const ALARM_URL = `${ORIGIN}/alarm.html`;
// Hearing-safety cap for the alarm sound.
const ALARM_VOLUME = '0.8';

export const chromePath = () => String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`;

// A hung helper must not hang the alarm start that is waiting for it.
const HELPER_TIMEOUT_MS = 15_000;
const execFileAsync = promisify(execFile);
export const defaultRun = (cmd, args) => execFileAsync(cmd, args, { windowsHide: true, timeout: HELPER_TIMEOUT_MS });
// Chrome must outlive a server restart; the keep-awake helper must not, so it stays attached and exits when its stdin closes.
const defaultStart = (cmd, args, { detached }) => {
  const child = spawn(cmd, args, { windowsHide: true, detached, stdio: [detached ? 'ignore' : 'pipe', 'ignore', 'ignore'] });
  if (detached) child.unref();
  return child;
};

const spawned = (child) => new Promise((resolve, reject) => {
  child.once('spawn', resolve);
  child.once('error', reject);
});

const pad = (n) => String(n).padStart(2, '0');
// A wake test that never fired must not fire later and pass for a real one.
const SLEEP_TEST_LIFETIME_MS = 5 * 60_000;
const SLEEP_FAILURE_WINDOW_MS = 3000;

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

export function createSystem({ run = defaultRun, start = defaultStart, lampPort, now = () => new Date(), sleepWatchMs = SLEEP_FAILURE_WINDOW_MS, taskDir = join(resolve(process.env.DATA_DIR ?? join(root, 'data')), 'tasks') }) {
  // A power request lasts as long as the helper holding it runs.
  const hold = (command) => {
    let child = null;
    return (on) => {
      if (on && !child) {
        const held = start(helper, [command], { detached: false });
        const forget = () => { if (child === held) child = null; };
        held.once('error', (error) => {
          console.error(`${command} failed:`, error.message);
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
  };
  // Only processes started with exactly this profile folder are ended, never the everyday Chrome.
  const closeChromeOnProfile = async (profile) => {
    const { stdout } = await run('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"]);
    const ours = profileFlag(profile);
    const pids = [].concat(stdout.trim() ? JSON.parse(stdout) : []).filter((proc) => ours.test(proc.CommandLine ?? '')).map((proc) => String(proc.ProcessId));
    await Promise.all(pids.map((pid) => run('taskkill', ['/F', '/T', '/PID', pid]).catch(() => {})));
  };
  const deleteTask = (name) => run('schtasks', ['/delete', '/f', '/tn', `NoSnooze\\${name}`]).catch(() => {});
  return {
    // Ring fires two minutes early so the laptop is awake and the server is up before the alarm time. The reminder is a one-shot
    // notification, so nothing has to be running for it. A task being absent is the normal case, so a failed delete is not an error.
    syncTasks: async (nextAt, reminderTime) => {
      const remindAt = nextAt && reminderMoment(nextAt, reminderTime);
      if (nextAt) await register('Ring', 'task-ring.xml', localStamp(new Date(nextAt.getTime() - WAKE_LEAD_MS)), launcher, '--ring');
      else await deleteTask('Ring');
      if (remindAt > now()) {
        const text = `Alarm ${pad(nextAt.getHours())}:${pad(nextAt.getMinutes())} \u2014 keep laptop on, lid open, plugged in`;
        await register('Remind', 'task-remind.xml', localStamp(remindAt), helper, `notify "NoSnooze" "${text}"`);
      } else await deleteTask('Remind');
    },
    prepareAudio: () => run(helper, ['volume', 'set', ALARM_VOLUME]),
    // The alarm has its own profile because a profile that is already running ignores new launch flags such as --kiosk and --autoplay-policy, so a window left open on it (such as the test page) is closed first.
    openAlarmPage: async () => {
      const profile = alarmProfile();
      // Failing to tidy up must not stop the alarm from opening.
      await closeChromeOnProfile(profile).catch(() => {});
      return spawned(start(chromePath(), [`--user-data-dir=${profile}`, '--kiosk', '--autoplay-policy=no-user-gesture-required', ALARM_URL], { detached: true }));
    },
    // Test tonight and Camera setup share the alarm's profile, so the camera grant they store is the one the morning uses.
    // Nothing is closed: a Chrome already running on that profile just gets one more window.
    openPage: (path) => spawned(start(chromePath(), [`--user-data-dir=${alarmProfile()}`, `--app=${ORIGIN}${path}`, '--window-size=1100,800', '--autoplay-policy=no-user-gesture-required'], { detached: true })),
    readVolume: async () => (await run(helper, ['volume', 'get'])).stdout,
    // The wake test only shows a notification, so it can never start the alarm. Sleeping runs detached because the helper blocks until the laptop wakes.
    sleepTest: async () => {
      await deleteTask('SleepTest');
      const wakeAt = now().getTime() + WAKE_LEAD_MS;
      await register('SleepTest', 'task-ring.xml', localStamp(new Date(wakeAt)), helper, 'notify "NoSnooze" "Wake test passed. The laptop woke by itself."', localStamp(new Date(wakeAt + SLEEP_TEST_LIFETIME_MS)));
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
    },
    keepAwake: hold('keepawake'),
    // A screen that turns itself off would hide the alarm they have to answer, so it stays on while the alarm rings.
    keepDisplayOn: hold('display'),
    lamp: async (on) => {
      const port = lampPort();
      if (port) await run(helper, ['relay', port, on ? 'on' : 'off']);
    },
  };
}
