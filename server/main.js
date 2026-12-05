import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isActive, isRehearsal } from '../public/js/logic/active.js';
import { LINES } from '../public/js/logic/voice.js';
import { AlarmController, STOP_PHRASE } from './alarm.js';
import { createAppWindow } from './app-window.js';
import { Arming, earlyRefusal, rehearsalRefusal } from './arming.js';
import { checkRoom, liveChecks, runChecks } from './checks.js';
import { createServer } from './http.js';
import { awaitsAlarm, shouldExit } from './lifetime.js';
import { log, logsWritten, prepareLogs } from './log.js';
import { modelFile, POSE_MODEL } from './models.js';
import { readMornings } from './mornings.js';
import { listSongs, queue, readMusic, recordPlayed, saveMusic, skip, songsDir, update, view } from './music.js';
import { createOllama, needsOllama, OllamaUnavailable } from './ollama.js';
import { addOwn, readOwn, removeOwn } from './own-thoughts.js';
import { addTrip, readRoom, saveRoom } from './room.js';
import { pruneRecordings, recordingRoutes, recordingSpace } from './recordings.js';
import { defaultSettings, nextAlarm, validateSettings } from './schedule.js';
import { selfieRoutes } from './selfies.js';
import { endNotice } from './session.js';
import { parsePowerLog, sleepTestResult } from './sleep-test.js';
import * as store from './store.js';
import { createSystem } from './system.js';
import { loadLibrary, nextThought, readHidden, setHidden } from './thoughts.js';
import { askYesNo, BED_QUESTION, findDoors, seesPerson } from './vision.js';
import { createVolumeKeeper } from './volume-keeper.js';

const HOST = '127.0.0.1';
const PORT = 4748;
const TICK_MS = 5000;
const CHECK_STATES = ['pass', 'fail', 'todo'];
const MAX_CHECK_RESULTS = 40;
// A longer line (an error message passed through) is cut, so one wordy result never costs the run its record.
const MAX_CHECK_DETAIL = 200;
const APP_ROUTES = ['settings', 'test', 'camera', 'thoughts'];
// Long enough for the response to leave before the process does.
const EXIT_DELAY_MS = 200;
const MAX_SKIPPED_STEPS = 40;
const SKIPPABLE_STEPS = ['drink', 'makeBed', 'washroom', 'squats'];
const REHEARSAL_COUNTDOWNS_SEC = [10, 30, 60];
// A rehearsal is practice, so what the mornings note and learn about the room stays as it was.
const KEPT_AS_IT_WAS = { status: 409, json: { error: 'A rehearsal keeps no records' } };
const NO_SUCH_SONG = { status: 404, json: { error: 'no such song' } };
const NO_SUCH_LINE = { status: 404, json: { error: 'no such line' } };
// Camera setup's questions to the local AI are worded for the wizard: 503 when it is not on this laptop, 502 when it did
// not answer.
const NO_SETUP_MODEL = { status: 503, json: { error: 'Vision model not set up' } };
// The time Test tonight gives them to switch the screen off before it is turned on again.
const SCREEN_TEST_DELAY_MS = 10_000;
// A sleep test asked about before its start has answered is still to come, not missing.
const SLEEP_TEST_STARTING = { state: 'waiting' };
const setupModelFailure = (error) => (error instanceof OllamaUnavailable ? { status: 503, json: { error: error.message } } : { status: 502, json: { error: "The local AI didn't answer" } });
// A page's log lines are bounded in size, shape and rate, so a page stuck in a loop can neither fill the disk nor crowd the
// other pages out of the log.
const PAGE_LOG_LEVELS = ['info', 'warn', 'error'];
const PAGE_LOG_AREAS = ['alarm', 'app', 'camera', 'test'];
const MAX_PAGE_LINE_BYTES = 2000;
const MAX_PAGE_EVENT = 40;
const MAX_PAGE_FIELDS = 12;
const PAGE_LINES_PER_WINDOW = 240;
const PAGE_LOG_WINDOW_MS = 60_000;
// More than any routine has, even one with every extra task.
const MAX_PASSED_TASKS = 12;
const DAY_MS = 24 * 3_600_000;

const isFlat = (fields) => fields !== null && typeof fields === 'object' && !Array.isArray(fields) && Object.keys(fields).length <= MAX_PAGE_FIELDS
  && Object.values(fields).every((value) => value === null || ['string', 'number', 'boolean'].includes(typeof value));

function pageLine(body) {
  const { level, area, event, fields = {} } = body ?? {};
  const valid = PAGE_LOG_LEVELS.includes(level) && PAGE_LOG_AREAS.includes(area) && typeof event === 'string' && event.length > 0 && event.length <= MAX_PAGE_EVENT && isFlat(fields);
  return valid ? { level, area, event, fields } : null;
}

const isIsoTime = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const isTaskList = (tasks) => Array.isArray(tasks) && tasks.length <= MAX_PASSED_TASKS && tasks.every((task) => typeof task?.type === 'string' && Number.isFinite(task.ms) && task.ms >= 0);

// Each page's lines are counted from its first one in a window.
function pageLineCounter() {
  const windows = new Map();
  return (area) => {
    const now = Date.now();
    const window = windows.get(area);
    if (window && now - window.from < PAGE_LOG_WINDOW_MS) return ++window.count;
    windows.set(area, { from: now, count: 1 });
    return 1;
  };
}

// Which version ran is worth knowing when a morning is gone over. Read from the files git keeps, which is cheap. In a
// worktree .git is a file naming the worktree's own git folder, and a branch lives in the folder all worktrees share,
// as its own file or packed with the rest. A copy without git simply leaves it out.
export function runningCommit(root = join(import.meta.dirname, '..')) {
  try {
    const dotGit = join(root, '.git');
    const git = statSync(dotGit).isFile() ? resolve(root, readFileSync(dotGit, 'utf8').replace(/^gitdir:/, '').trim()) : dotGit;
    const head = readFileSync(join(git, 'HEAD'), 'utf8').trim();
    const ref = head.match(/^ref: (.+)$/)?.[1];
    if (!ref) return head.slice(0, 7);
    const common = existsSync(join(git, 'commondir')) ? resolve(git, readFileSync(join(git, 'commondir'), 'utf8').trim()) : git;
    const loose = [git, common].map((dir) => join(dir, ref)).find((file) => existsSync(file));
    const line = loose ? readFileSync(loose, 'utf8') : readFileSync(join(common, 'packed-refs'), 'utf8').split('\n').find((entry) => entry.trim().endsWith(` ${ref}`));
    return line?.slice(0, 7);
  } catch {
    return undefined;
  }
}

const appWindow = createAppWindow({ open: () => system.openApp() });
const system = createSystem({ lampPort: () => store.read('settings', defaultSettings()).lampPort, askAppToClose: appWindow.askClose });
const volume = createVolumeKeeper({ system, store });
const ollama = createOllama();

const liveTools = {
  system,
  volume,
  collectChecks: () => runChecks(liveChecks({ system, ollama, loadSettings: () => store.read('settings', defaultSettings()), loadArmed: () => store.read('armed', null) })),
  findDoors: needsOllama(ollama, findDoors),
  seesPerson: needsOllama(ollama, seesPerson),
  appWindow,
  poseModel: modelFile(POSE_MODEL, fetch),
  recordingSpace,
};
const askBed = needsOllama(ollama, askYesNo);

function randomSong() {
  const songs = listSongs();
  return songs.length ? join(songsDir(), songs[Math.floor(Math.random() * songs.length)]) : null;
}

export function createRoutes(alarm, arming, lifetime, askVision = askBed, tools = liveTools) {
  // Settings saved before a setting or a morning extra existed lack it, so the defaults fill the gap; a morning extra since
  // removed is dropped, so they still save.
  const loadSettings = () => {
    const settings = { ...defaultSettings(), ...store.read('settings', defaultSettings()) };
    const known = defaultSettings().extras;
    return { ...settings, extras: { ...known, ...Object.fromEntries(Object.entries(settings.extras).filter(([key]) => key in known)) } };
  };
  const rehearsing = () => isRehearsal(alarm.current());
  const alarmOn = () => isActive(alarm.current());
  const countPageLine = pageLineCounter();
  // The last run is shown until the next one, so the row a change has made stale is brought up to date in it.
  const refreshRoomCheck = async () => {
    const { id, ok, detail } = await checkRoom();
    const last = store.readSafely('checks-last', null);
    if (last) store.write('checks-last', { ...last, results: last.results.map((result) => (result.id === id ? { id, state: ok ? 'pass' : 'fail', detail } : result)) });
  };
  // When the last sleep test started and when its timer is due; only that test is ever judged.
  let sleepTest = null;
  return new Map([
    ['GET /api/settings', async () => ({ status: 200, json: loadSettings() })],
    ['PUT /api/settings', async (req, body) => {
      const result = validateSettings(body);
      if (!result.ok) return { status: 400, json: { error: result.error } };
      const before = loadSettings();
      store.write('settings', result.value);
      // Only which keys changed: the name is the user's own.
      log.info('settings', 'saved', { changed: Object.keys(result.value).filter((key) => JSON.stringify(result.value[key]) !== JSON.stringify(before[key])) });
      try {
        await arming.rearm();
      } catch (error) {
        return { status: 500, json: { error: `Saved, but the wake-up task could not be registered: ${error.message}` } };
      }
      return { status: 200, json: result.value };
    }],
    // The armed time is what will ring: an early check-in or a skip can have moved it past the settings' next time.
    ['GET /api/next', async () => {
      const at = store.readSafely('armed', null)?.at ?? nextAlarm(loadSettings(), new Date())?.toISOString() ?? null;
      return { status: 200, json: { at } };
    }],
    ['GET /api/alarm', async () => ({ status: 200, json: alarm.current() })],
    ['GET /api/alarm/early', async () => {
      const armed = store.readSafely('armed', null);
      const available = !earlyRefusal(armed, alarm.current(), new Date());
      return { status: 200, json: { available, until: available ? armed.at : null } };
    }],
    ['POST /api/alarm/early', async () => {
      const armed = store.readSafely('armed', null);
      const error = earlyRefusal(armed, alarm.current(), new Date());
      return error ? { status: 409, json: { error } } : { status: 200, json: await alarm.start('early', { alarmAt: armed.at }) };
    }],
    ['GET /api/alarm/rehearse', async () => {
      const reason = rehearsalRefusal(store.readSafely('armed', null), alarm.current(), new Date());
      return { status: 200, json: { available: !reason, reason } };
    }],
    // The countdown gives the user time to lie down, so the rehearsal starts the way a morning does.
    ['POST /api/alarm/rehearse', async (req, body) => {
      if (!REHEARSAL_COUNTDOWNS_SEC.includes(body?.countdownSec)) return { status: 400, json: { error: `countdownSec must be one of ${REHEARSAL_COUNTDOWNS_SEC.join(', ')}` } };
      const error = rehearsalRefusal(store.readSafely('armed', null), alarm.current(), new Date());
      if (error) return { status: 409, json: { error } };
      return { status: 200, json: await alarm.start('rehearsal', { ringsAt: new Date(Date.now() + body.countdownSec * 1000).toISOString() }) };
    }],
    // Shown wherever it is asked for: the phrase is there to take effort, not to be a secret.
    ['GET /api/stop-phrase', async () => ({ status: 200, json: { phrase: STOP_PHRASE } })],
    ...selfieRoutes({ loadSettings, alarm }),
    ...recordingRoutes({ loadSettings, alarm, space: tools.recordingSpace }),
    ['GET /api/song', async () => {
      const file = randomSong();
      return file ? { status: 200, file } : { status: 404, json: { error: 'no songs' } };
    }],
    // Names arrive percent-encoded, and only a name listed in the folder is served.
    ['GET /api/song/:id', async (req, body, id) => {
      let name;
      try {
        name = decodeURIComponent(id);
      } catch {
        return NO_SUCH_SONG;
      }
      return listSongs().includes(name) ? { status: 200, file: join(songsDir(), name) } : NO_SUCH_SONG;
    }],
    ['GET /api/songs', async () => ({ status: 200, json: { count: listSongs().length } })],
    // Only a line on the fixed list is served, so nothing from the address reaches the file system.
    ['GET /api/voice/:id', async (req, body, id) => (Object.hasOwn(LINES, id) ? { status: 200, file: join(store.dataDir(), 'voice', `${id}.mp3`) } : NO_SUCH_LINE)],
    // The voice guide speaks at the level they left the laptop at, kept while the alarm rings, muted or not.
    ['GET /api/voice/level', async () => ({ status: 200, json: { level: tools.volume.keptLevel() } })],
    ['GET /api/music', async () => ({ status: 200, json: view(readMusic(alarmOn())) })],
    ['PUT /api/music', async (req, body) => {
      const { music, error } = update(readMusic(alarmOn()), body, Math.random);
      return error ? { status: 400, json: { error } } : { status: 200, json: view(saveMusic(music)) };
    }],
    ['POST /api/music/skip', async (req, body) => {
      const music = readMusic(alarmOn());
      return music.order.includes(body?.name) ? { status: 200, json: view(saveMusic(skip(music, body.name))) } : NO_SUCH_SONG;
    }],
    ['POST /api/music/play-next', async (req, body) => {
      const music = readMusic(alarmOn());
      return music.order.includes(body?.name) ? { status: 200, json: view(saveMusic({ ...music, nextOnce: body.name })) } : NO_SUCH_SONG;
    }],
    ['GET /api/music/queue', async () => ({ status: 200, json: { queue: queue(readMusic(alarmOn())) } })],
    // Only the alarm that is ringing moves the place, so a page left from an earlier one cannot, and a rehearsal plays
    // from the place without moving it.
    ['POST /api/music/played', async (req, body) => {
      if (typeof body?.startedAt !== 'string' || body.startedAt !== alarm.current()?.startedAt) return { status: 409, json: { error: 'That alarm is over.' } };
      if (rehearsing()) return KEPT_AS_IT_WAS;
      if (typeof body.song !== 'string' || !Number.isFinite(body.atSec) || body.atSec < 0) return { status: 400, json: { error: 'song and atSec are required' } };
      recordPlayed(body.song, body.atSec);
      return { status: 200, json: {} };
    }],
    // Created first, so there is a folder to drop the first songs into.
    ['POST /api/songs/open', async () => {
      try {
        mkdirSync(songsDir(), { recursive: true });
        await tools.system.openFolder(songsDir());
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    ['GET /api/lamp/ports', async () => {
      try {
        return { status: 200, json: { ports: await tools.system.listPorts() } };
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
    }],
    ['GET /api/thought', async () => {
      const thought = nextThought(alarm.current()?.startedAt ?? null);
      return thought ? { status: 200, json: thought } : { status: 404, json: { error: 'no thoughts' } };
    }],
    ['GET /api/thoughts', async () => {
      const hidden = readHidden();
      return { status: 200, json: [...readOwn().map((t) => ({ ...t, own: true })), ...loadLibrary().map((t) => ({ ...t, own: false, hidden: hidden.includes(t.id) }))] };
    }],
    ['POST /api/thoughts/:id/hide', async (req, body, id) => (setHidden(id, true) ? { status: 200, json: {} } : { status: 404, json: { error: 'no such built-in line' } })],
    ['POST /api/thoughts/:id/restore', async (req, body, id) => (setHidden(id, false) ? { status: 200, json: {} } : { status: 404, json: { error: 'no such built-in line' } })],
    ['POST /api/thoughts', async (req, body) => {
      const { thought, error } = addOwn(body?.text, loadLibrary(), new Date());
      return error ? { status: 400, json: { error } } : { status: 200, json: { ...thought, own: true } };
    }],
    // The curated lines are checked against their sources, so only their own can go.
    ['DELETE /api/thoughts/:id', async (req, body, id) => {
      if (loadLibrary().some((t) => t.id === id)) return { status: 403, json: { error: 'only your own lines can be removed' } };
      return removeOwn(id) ? { status: 200, json: {} } : { status: 404, json: { error: 'no such line' } };
    }],
    ['POST /api/alarm/heartbeat', async (req, body) => {
      alarm.heartbeat(body?.hidden === true, { startedAt: body?.startedAt, progress: body?.progress });
      return { status: 200, json: alarm.current() };
    }],
    ['POST /api/ui/heartbeat', async (req, body) => {
      lifetime.uiBeat();
      return { status: 200, json: tools.appWindow.beat(body?.hidden === true) };
    }],
    // The tray brings an open app window to the front and leaves the page it asked for, for the window's next beat.
    ['POST /api/ui/route', async (req, body) => {
      if (!APP_ROUTES.includes(body?.route)) return { status: 400, json: { error: `route must be one of ${APP_ROUTES.join(', ')}` } };
      tools.appWindow.ask(body.route);
      return { status: 200, json: {} };
    }],
    // Quitting must not be a way around the stop phrase.
    ['POST /api/quit', async (req, body) => {
      const due = awaitsAlarm(store.readSafely('armed', null), new Date());
      if (isActive(alarm.current()) || due) {
        try {
          await alarm.stop(body?.phrase);
        } catch (error) {
          return { status: 400, json: { error: error.message } };
        }
        if (due) await arming.skip().catch((error) => log.error('arming', 'skip failed', { error: error.message }));
      }
      lifetime.exit();
      return { status: 200, json: {} };
    }],
    // 503 means no vision model is configured, 502 that it failed; either way the page lets the bed step go.
    // The 1 MB body limit in http.js fits a 720p JPEG as base64 (about 0.5 MB).
    ['POST /api/vision', async (req, body) => {
      const model = loadSettings().visionModel;
      if (!model) return { status: 503, json: { error: 'no vision model configured' } };
      if (typeof body?.imageBase64 !== 'string' || !body.imageBase64) return { status: 400, json: { error: 'imageBase64 is required' } };
      try {
        return { status: 200, json: { bedMade: await askVision({ model, imageBase64: body.imageBase64, question: BED_QUESTION }) } };
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
    }],
    // A step the routine gave up on is noted, so Test tonight can say when the model keeps calling a made bed unmade.
    ['POST /api/routine/skipped', async (req, body) => {
      if (rehearsing()) return KEPT_AS_IT_WAS;
      if (!SKIPPABLE_STEPS.includes(body?.step)) return { status: 400, json: { error: `step must be one of ${SKIPPABLE_STEPS.join(', ')}` } };
      const { skipped } = store.read('skipped-steps', { skipped: [] });
      store.write('skipped-steps', { skipped: [...skipped, { step: body.step, at: new Date().toISOString() }].slice(-MAX_SKIPPED_STEPS) });
      return { status: 200, json: {} };
    }],
    ['GET /api/room', async () => ({ status: 200, json: readRoom() })],
    ['PUT /api/room', async (req, body) => {
      if (rehearsing()) return KEPT_AS_IT_WAS;
      const { room, error } = saveRoom(body, new Date());
      if (error) return { status: 400, json: { error } };
      await refreshRoomCheck();
      return { status: 200, json: room };
    }],
    // Only the boxes come back; the picture is passed in memory and never kept.
    ['POST /api/room/doors', async (req, body) => {
      const model = loadSettings().visionModel;
      if (!model) return NO_SETUP_MODEL;
      const { imageBase64, width, height } = body ?? {};
      if (typeof imageBase64 !== 'string' || !imageBase64 || ![width, height].every((v) => Number.isInteger(v) && v > 0)) {
        return { status: 400, json: { error: 'imageBase64, width and height are required' } };
      }
      try {
        return { status: 200, json: { doors: await tools.findDoors({ model, imageBase64, width, height }) } };
      } catch (error) {
        return setupModelFailure(error);
      }
    }],
    // Camera setup asks this when its pose model goes on seeing someone in what may be an empty chair or a rumpled bed.
    // The local AI misses most people lying half hidden, so no morning ever asks it. The picture is never kept.
    ['POST /api/room/empty', async (req, body) => {
      const model = loadSettings().visionModel;
      if (!model) return NO_SETUP_MODEL;
      if (typeof body?.imageBase64 !== 'string' || !body.imageBase64) return { status: 400, json: { error: 'imageBase64 is required' } };
      try {
        return { status: 200, json: { empty: !(await tools.seesPerson({ model, imageBase64: body.imageBase64 })) } };
      } catch (error) {
        return setupModelFailure(error);
      }
    }],
    ['POST /api/room/trips', async (req, body) => {
      if (rehearsing()) return KEPT_AS_IT_WAS;
      const { trip, error } = addTrip(body);
      if (error) return { status: 400, json: { error } };
      await refreshRoomCheck();
      return { status: 200, json: trip };
    }],
    ['GET /api/models/pose', async () => {
      const file = await tools.poseModel.verified();
      return file ? { status: 200, file } : { status: 404, json: { error: 'no pose model' } };
    }],
    // Only ever asked for from Camera setup, and never while an alarm needs the laptop.
    ['POST /api/models/pose/download', async () => {
      if (alarmOn()) return { status: 409, json: { error: 'an alarm is ringing' } };
      try {
        await tools.poseModel.download();
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    ['GET /api/checks', async () => {
      const results = await tools.collectChecks();
      for (const { id, ok, detail } of results) log.info('checks', 'result', { id, state: ok ? 'pass' : 'fail', detail });
      return { status: 200, json: results };
    }],
    // Kept here so Settings and a reopened Test tonight can show the last run, with each result's line.
    ['GET /api/checks/last', async () => ({ status: 200, json: store.read('checks-last', null) })],
    ['PUT /api/checks/last', async (req, body) => {
      const results = body?.results;
      const valid = Array.isArray(results) && results.length <= MAX_CHECK_RESULTS
        && results.every((r) => typeof r?.id === 'string' && CHECK_STATES.includes(r.state) && (r.detail === undefined || typeof r.detail === 'string'));
      if (!valid) return { status: 400, json: { error: 'results must be a list of {id, state, detail}' } };
      const last = { at: new Date().toISOString(), results: results.map(({ id, state, detail }) => ({ id, state, detail: detail?.slice(0, MAX_CHECK_DETAIL) })) };
      store.write('checks-last', last);
      return { status: 200, json: last };
    }],
    // Sets the alarm volume so the page's playback is what the morning will sound like, keeping their own level first.
    ['POST /api/checks/sound', async () => {
      try {
        await tools.volume.keep();
        await tools.volume.raise();
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    // Sent when the sound test is over, however it went. An alarm that rings by then puts their level back when it stops.
    ['POST /api/checks/sound/done', async () => {
      if (alarm.current()?.phase === 'ringing') return { status: 200, json: {} };
      try {
        await tools.volume.restore();
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    ['POST /api/checks/lamp', async (req, body) => {
      if (typeof body?.on !== 'boolean') return { status: 400, json: { error: 'on must be true or false' } };
      if (!loadSettings().lampPort) return { status: 400, json: { error: 'no lamp port configured' } };
      try {
        await tools.system.lamp(body.on);
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    // Sleeping the laptop mid-alarm would silence it. A new start forgets the test before it, so that one's result can never
    // be read as this one's.
    ['POST /api/checks/sleep-test', async () => {
      sleepTest = null;
      if (isActive(alarm.current())) return { status: 409, json: { error: 'an alarm is ringing' } };
      sleepTest = SLEEP_TEST_STARTING;
      try {
        sleepTest = await tools.system.sleepTest();
      } catch (error) {
        sleepTest = null;
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    // Asked once the page is back. 502 leaves the verdict to the page's clock.
    ['GET /api/checks/sleep-test', async () => {
      if (!sleepTest) return { status: 409, json: { error: 'No sleep test is running' } };
      if (sleepTest === SLEEP_TEST_STARTING) return { status: 200, json: SLEEP_TEST_STARTING };
      try {
        const result = sleepTestResult(parsePowerLog(await tools.system.readPowerLog(sleepTest.startedAt)), sleepTest, new Date());
        return result ? { status: 200, json: result } : { status: 502, json: { error: "Windows' log doesn't say how it woke" } };
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
    }],
    ['POST /api/checks/screen', async () => {
      await new Promise((resolve) => setTimeout(resolve, SCREEN_TEST_DELAY_MS));
      try {
        await tools.system.screenOn();
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    // The page names the session it ran, so a page left over from a rehearsal cannot pass the morning that replaced it.
    ['POST /api/alarm/pass', async (req, body) => {
      if (typeof body?.startedAt !== 'string' || body.startedAt !== alarm.current()?.startedAt) return { status: 409, json: { error: 'That alarm is over.' } };
      const { upAt, tasks } = body;
      if (!(upAt === null || isIsoTime(upAt)) || !isTaskList(tasks)) return { status: 400, json: { error: `upAt must be a time or null, and tasks at most ${MAX_PASSED_TASKS} {type, ms}` } };
      return { status: 200, json: await alarm.pass({ upAt, tasks: tasks.map(({ type, ms }) => ({ type, ms })) }) };
    }],
    // Asked by the re-check's page when it finds them back in bed, or no click comes; named like the pass, so a page left
    // over cannot take a later alarm full screen.
    ['POST /api/alarm/escalate', async (req, body) => {
      if (typeof body?.startedAt !== 'string' || body.startedAt !== alarm.current()?.startedAt) return { status: 409, json: { error: 'That alarm is over.' } };
      try {
        return { status: 200, json: await alarm.escalate() };
      } catch (error) {
        return { status: 409, json: { error: error.message } };
      }
    }],
    ['GET /api/mornings', async () => ({ status: 200, json: { mornings: readMornings() } })],
    // Shown when they first stand, only while Plan when you stand is on.
    ['GET /api/plan', async () => {
      const { extras, plan } = loadSettings();
      return { status: 200, json: { plan: extras.plan && plan ? plan : null } };
    }],
    ['POST /api/alarm/rehearse/end', async (req, body) => {
      try {
        return { status: 200, json: await alarm.endRehearsal(body?.startedAt) };
      } catch (error) {
        return { status: 409, json: { error: error.message } };
      }
    }],
    ['POST /api/alarm/stop', async (req, body) => {
      try {
        return { status: 200, json: await alarm.stop(body?.phrase) };
      } catch (error) {
        return { status: 400, json: { error: error.message } };
      }
    }],
    // The first line over a page's limit is noted, so a gap in its lines is explained.
    ['POST /api/log', async (req, body) => {
      if (Buffer.byteLength(JSON.stringify(body) ?? '') > MAX_PAGE_LINE_BYTES) return { status: 413, json: { error: 'log line too long' } };
      const line = pageLine(body);
      if (!line) return { status: 400, json: { error: 'a log line is {level, area, event, fields}' } };
      const count = countPageLine(line.area);
      if (count > PAGE_LINES_PER_WINDOW) {
        if (count === PAGE_LINES_PER_WINDOW + 1) log.warn(line.area, 'lines dropped', { limit: PAGE_LINES_PER_WINDOW });
        return { status: 429, json: { error: 'too many log lines' } };
      }
      log[line.level](line.area, line.event, line.fields);
      return { status: 200, json: {} };
    }],
  ]);
}

// Only the process that owns the port may run the alarm: a second one, started while the first still runs, must leave
// before it reads or changes anything. The routes need the alarm, so they are filled in once it is built.
export async function serveAlarm(port, start) {
  const routes = new Map();
  const server = createServer({ routes });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
  for (const [key, route] of start(server)) routes.set(key, route);
  return server;
}

if (import.meta.main) {
  const clock = { now: () => new Date() };
  const startedAt = clock.now();
  let lastUiBeatAt = null;
  // Never awaited and never throws: the alarm must not wait for the model, and without it the bed step is skipped.
  const vision = {
    async warm() {
      try {
        const model = store.read('settings', defaultSettings()).visionModel;
        if (model) store.write('vision-warmup', { model, ms: await ollama.warm(model), at: clock.now().toISOString() });
      } catch (error) {
        log.warn('vision', 'warm-up failed', { error: error.message });
      }
    },
    release: () => ollama.release(),
  };
  try {
    await serveAlarm(PORT, (server) => {
      prepareLogs();
      log.info('server', 'start', { port: PORT, node: process.version, commit: runningCommit() });
      const prune = () => {
        try {
          pruneRecordings(Date.now());
        } catch (error) {
          log.warn('recordings', 'prune failed', { error: error.code });
        }
      };
      prune();
      setInterval(prune, DAY_MS);
      const onChange = (before, after) => {
        const notice = endNotice(before, after);
        if (notice) appWindow.sessionEnded(notice);
        // A morning that used its plan up leaves tonight's reminder to ask for the next one.
        if (before.phase === 'ringing' && after.plan) arming.refreshReminder().catch((error) => log.error('arming', 'reminder refresh failed', { error: error.message }));
        // What the alarm played is drawn into the next pass once it is over, so the next alarm finds it ready. A songs
        // folder that can't be read must not stand in the way of the alarm ending.
        if (!isActive(before) || isActive(after)) return;
        try {
          readMusic(false);
        } catch (error) {
          log.warn('music', 'settling the songs failed', { error: error.message });
        }
      };
      const alarm = new AlarmController({ system, store, clock, vision, volume, onChange });
      const arming = new Arming({ store, alarm, system, vision, clock });
      // An Ollama this app started must not outlive it. A tick can ask again while the release is still under way.
      let exiting = false;
      // A quit that ended a session must not open the app window on a server about to stop.
      let quitting = false;
      const exitNow = async (reason) => {
        if (exiting) return;
        exiting = true;
        log.info('server', 'stop', { reason });
        server.close();
        // Nothing rings by the time the app leaves, so a level still kept goes back first; one that won't stays for the next start.
        await volume.restore().catch((error) => log.warn('volume', 'restore failed', { error: error.message }));
        await vision.release();
        await logsWritten();
        process.exit(0);
      };
      const lifetime = {
        uiBeat: () => (lastUiBeatAt = clock.now()),
        // A window opened just before the quit gets to load its page first.
        exit: () => {
          quitting = true;
          const leave = () => (appWindow.loading() ? setTimeout(leave, EXIT_DELAY_MS) : exitNow('quit'));
          setTimeout(leave, EXIT_DELAY_MS);
        },
      };
      const tick = async () => {
        await Promise.all([alarm.tick(), arming.tick()]);
        // After the alarm's own tick, so a morning or re-check it has just started is seen before the profile is touched.
        if (!quitting) await appWindow.tick(() => isActive(alarm.current()) || awaitsAlarm(store.readSafely('armed', null), clock.now()));
        const now = clock.now();
        if (shouldExit({ session: alarm.current(), armed: store.readSafely('armed', null), now, lastUiBeatAt, startedAt })) await exitNow('idle');
      };
      setInterval(() => tick().catch((error) => log.error('server', 'tick failed', { error })), TICK_MS);
      arming.boot().catch((error) => log.error('arming', 'boot failed', { error }));
      return createRoutes(alarm, arming, lifetime);
    });
  } catch (error) {
    console.error(`NoSnooze did not start: ${error.message}`);
    log.error('server', 'start failed', { error: error.message });
    await logsWritten();
    process.exit(1);
  }
}
