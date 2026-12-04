import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOOR_MARGIN, nearPolygon } from '../public/js/logic/room.js';
import { isSong } from './music.js';
import { OLLAMA_URL } from './ollama.js';
import { readRoom, readTrips } from './room.js';
import { WAKE_LEAD_MS } from './schedule.js';
import * as store from './store.js';
import { defaultRun, localStamp } from './system.js';

const LOCK_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor.lock.json');
const OLLAMA_TIMEOUT_MS = 3000;
// Exits are judged on their last few washroom trips, and only once there are enough of them to mean something.
const RECENT_TRIPS = 5;
const MIN_TRIPS = 3;
const WEEK_MS = 7 * 24 * 60 * 60_000;
const NEXT_ALARM_WINDOW_MS = 7 * 24 * 60 * 60_000;
const NEEDS_SETUP = String.raw`Run windows\setup.ps1 as admin`;
const NO_VISION = 'Vision model not set up \u2014 bed check falls back to a stretch';

const pass = (id, detail) => ({ id, ok: true, detail });
const fail = (id, detail) => ({ id, ok: false, detail });

// Windows hides the lid and sign-in settings from a plain query, so the hidden ones are asked for too.
async function acIndex(run, subgroup, setting) {
  const { stdout } = await run('powercfg', ['/qh', 'SCHEME_CURRENT', subgroup, setting]);
  const match = stdout.match(/Current AC Power Setting Index:\s*0x([0-9a-f]+)/i);
  if (!match) throw new Error(`could not read ${setting}`);
  return parseInt(match[1], 16);
}

const hhmm = (stamp) => stamp.slice(11, 16);

async function nextAlarm({ loadArmedAt, now }) {
  const armedAt = await loadArmedAt();
  if (!armedAt) return fail('nextAlarm', 'No alarm is armed');
  if (Number.isNaN(armedAt.getTime())) return fail('nextAlarm', 'The armed alarm time is unreadable');
  if (armedAt <= now) return fail('nextAlarm', 'Next alarm time has already passed');
  if (armedAt - now > NEXT_ALARM_WINDOW_MS) return fail('nextAlarm', 'Next alarm is more than 7 days away');
  return pass('nextAlarm', 'Armed, within the next 7 days');
}

async function ringTask({ loadArmedAt, run }) {
  const armedAt = await loadArmedAt();
  if (!armedAt) return fail('ringTask', 'Nothing armed, so no wake task is expected');
  let xml;
  try {
    ({ stdout: xml } = await run('schtasks', ['/query', '/tn', String.raw`NoSnooze\Ring`, '/xml']));
  } catch {
    return fail('ringTask', 'Wake task is not registered');
  }
  const expected = localStamp(new Date(armedAt.getTime() - WAKE_LEAD_MS));
  const actual = xml.match(/<StartBoundary>([^<]+)<\/StartBoundary>/)?.[1] ?? '';
  if (actual.slice(0, 16) !== expected.slice(0, 16)) return fail('ringTask', `Wake task is set for ${hhmm(actual) || 'nothing'}, expected ${hhmm(expected)}`);
  if (/<Enabled>false<\/Enabled>/i.test(xml)) return fail('ringTask', 'Wake task is disabled');
  if (!/<WakeToRun>true<\/WakeToRun>/i.test(xml)) return fail('ringTask', 'Wake task cannot wake the laptop');
  return pass('ringTask', `Wakes the laptop at ${hhmm(expected)}`);
}

async function powerSetting({ run }, id, subgroup, setting, wanted) {
  return (await acIndex(run, subgroup, setting)) === wanted ? pass(id, 'Plugged in: ok') : fail(id, NEEDS_SETUP);
}

function songs({ songs: list }) {
  const count = list().filter(isSong).length;
  return count ? pass('songs', `${count} song${count === 1 ? '' : 's'}`) : fail('songs', 'No songs in the songs folder');
}

async function volume({ readVolume, loadSettings }) {
  const [level, muted, ...device] = (await readVolume()).trim().split(' ');
  const name = device.join(' ');
  if (Number.isNaN(Number.parseFloat(level))) return fail('volume', 'The volume could not be read');
  if (muted === 'True') return fail('volume', `${name} is muted`);
  // Their own level comes back after the alarm, so the line says the level it rings at.
  return Math.round(Number(level) * 100) > 0 ? pass('volume', `${name} · alarm at ${Math.round(((await loadSettings()).alarmVolume ?? 1) * 100)}%`) : fail('volume', `${name} is at 0%`);
}

const seconds = (ms) => (ms < 10_000 ? (ms / 1000).toFixed(1) : String(Math.round(ms / 1000)));

async function vision({ loadSettings, ollamaModels, pinnedDigest, loadWarmup, loadSkippedBedChecks, now }) {
  const model = (await loadSettings()).visionModel;
  if (!model) return fail('vision', NO_VISION);
  let installed;
  try {
    installed = await ollamaModels();
  } catch (error) {
    return fail('vision', error.message);
  }
  const found = installed.find((entry) => entry.name === model || entry.name === `${model}:latest`);
  if (!found) return fail('vision', `Ollama does not have ${model}`);
  const warmup = loadWarmup();
  const ready = warmup?.model === model ? `Loaded in ${seconds(warmup.ms)} s · ${model}` : `${model} ready`;
  const skipped = loadSkippedBedChecks().filter((at) => now - new Date(at) < WEEK_MS).length;
  const note = skipped ? ` · bed check skipped ${skipped}× this week` : '';
  const pinned = pinnedDigest(model);
  if (!pinned) return pass('vision', `${ready}, digest not pinned yet${note}`);
  return found.digest === pinned ? pass('vision', `${ready}${note}`) : fail('vision', `${model} digest differs from the pinned one`);
}

// A map from before a camera move, or exits that keep missing the washroom door, would make the washroom step wait forever.
async function room({ loadRoom, loadTrips }) {
  const map = await loadRoom();
  if (!map.bed) return fail('room', 'No bed found yet');
  if (map.moved) return fail('room', 'The camera moved since the room was mapped');
  if (map.washroom === null) return fail('room', 'Washroom door not set');
  const exits = (await loadTrips()).slice(-RECENT_TRIPS).map((trip) => trip.exit).filter(Boolean);
  const missed = exits.filter((spot) => !nearPolygon(spot, map.doors[map.washroom].points, DOOR_MARGIN)).length;
  if (exits.length >= MIN_TRIPS && missed > exits.length / 2) return fail('room', `${missed} of your last ${exits.length} exits were away from the washroom door`);
  return pass('room', 'Bed found, washroom door set');
}

async function lamp({ loadSettings }) {
  const { lampPort } = await loadSettings();
  return lampPort ? pass('lamp', `Relay on ${lampPort}`) : pass('lamp', 'Skipped, no lamp port set');
}

// A check that cannot run is a failed check; it must never hide the others.
async function guarded(id, check) {
  try {
    return await check();
  } catch (error) {
    return fail(id, error.message);
  }
}

// A saved room or a new trip changes what the room check finds, so it is run again on its own.
export const checkRoom = () => guarded('room', () => room({ loadRoom: readRoom, loadTrips: readTrips }));

export function runChecks(deps) {
  return Promise.all([
    guarded('nextAlarm', () => nextAlarm(deps)),
    guarded('ringTask', () => ringTask(deps)),
    guarded('wakeTimers', () => powerSetting(deps, 'wakeTimers', 'SUB_SLEEP', 'RTCWAKE', 1)),
    guarded('signIn', () => powerSetting(deps, 'signIn', 'SUB_NONE', 'CONSOLELOCK', 0)),
    // A lid closed at night would sleep the laptop past its wake task.
    guarded('lid', () => powerSetting(deps, 'lid', 'SUB_BUTTONS', 'LIDACTION', 0)),
    guarded('songs', () => songs(deps)),
    guarded('volume', () => volume(deps)),
    guarded('vision', () => vision(deps)),
    guarded('room', () => room(deps)),
    guarded('lamp', () => lamp(deps)),
  ]);
}

// Everything that can fail to load is read lazily, inside a check, so a damaged file fails one row instead of the whole page.
export function liveChecks({ system, ollama, loadSettings, loadArmed }) {
  return {
    loadSettings,
    loadArmedAt: () => {
      const armed = loadArmed();
      return armed?.at ? new Date(armed.at) : null;
    },
    now: new Date(),
    run: defaultRun,
    readVolume: system.readVolume,
    // A songs folder that was never created simply has no songs.
    songs: () => {
      try {
        return readdirSync(join(store.dataDir(), 'songs'));
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    },
    // Ollama runs only on demand, so the check starts it; it stops again when the app exits.
    ollamaModels: async () => {
      await ollama.ensureOllama();
      const response = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
      return (await response.json()).models;
    },
    pinnedDigest: (model) => JSON.parse(readFileSync(LOCK_FILE, 'utf8')).ollama?.[model]?.digest,
    loadWarmup: () => store.read('vision-warmup', null),
    loadSkippedBedChecks: () => store.read('skipped-steps', { skipped: [] }).skipped.filter((s) => s.step === 'makeBed').map((s) => s.at),
    loadRoom: readRoom,
    loadTrips: readTrips,
  };
}
