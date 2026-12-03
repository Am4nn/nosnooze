import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { isActive, isRehearsal } from '../public/js/logic/active.js';
import { AlarmController, STOP_PHRASE } from './alarm.js';
import { createAppWindow } from './app-window.js';
import { Arming, earlyRefusal, rehearsalRefusal } from './arming.js';
import { liveChecks, runChecks } from './checks.js';
import { createServer } from './http.js';
import { awaitsAlarm, shouldExit } from './lifetime.js';
import { modelFile, POSE_MODEL } from './models.js';
import { listSongs, queue, readMusic, recordPlayed, saveMusic, skip, songsDir, update, view } from './music.js';
import { createOllama, needsOllama, OllamaUnavailable } from './ollama.js';
import { addOwn, readOwn, removeOwn } from './own-thoughts.js';
import { addTrip, readRoom, saveRoom } from './room.js';
import { defaultSettings, nextAlarm, validateSettings } from './schedule.js';
import { endNotice } from './session.js';
import * as store from './store.js';
import { createSystem } from './system.js';
import { loadLibrary, nextThought, readHidden, setHidden } from './thoughts.js';
import { askYesNo, BED_QUESTION, findDoors, seesPerson } from './vision.js';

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
const SKIPPABLE_STEPS = ['drink', 'makeBed', 'washroom'];
const REHEARSAL_COUNTDOWNS_SEC = [10, 30, 60];
// A rehearsal is practice, so what the mornings note and learn about the room stays as it was.
const KEPT_AS_IT_WAS = { status: 409, json: { error: 'A rehearsal keeps no records' } };
const NO_SUCH_SONG = { status: 404, json: { error: 'no such song' } };
// Camera setup's questions to the local AI are worded for the wizard: 503 when it is not on this laptop, 502 when it did
// not answer.
const NO_SETUP_MODEL = { status: 503, json: { error: 'Vision model not set up' } };
const setupModelFailure = (error) => (error instanceof OllamaUnavailable ? { status: 503, json: { error: error.message } } : { status: 502, json: { error: "The local AI didn't answer" } });

const system = createSystem({ lampPort: () => store.read('settings', defaultSettings()).lampPort });
const ollama = createOllama();

const liveTools = {
  system,
  collectChecks: () => runChecks(liveChecks({ system, ollama, loadSettings: () => store.read('settings', defaultSettings()), loadArmed: () => store.read('armed', null) })),
  findDoors: needsOllama(ollama, findDoors),
  seesPerson: needsOllama(ollama, seesPerson),
  appWindow: createAppWindow({ open: () => system.openApp() }),
  poseModel: modelFile(POSE_MODEL, fetch),
};
const askBed = needsOllama(ollama, askYesNo);

function randomSong() {
  const songs = listSongs();
  return songs.length ? join(songsDir(), songs[Math.floor(Math.random() * songs.length)]) : null;
}

export function createRoutes(alarm, arming, lifetime, askVision = askBed, tools = liveTools) {
  // Settings saved before a setting existed lack it, so the defaults fill the gap.
  const loadSettings = () => ({ ...defaultSettings(), ...store.read('settings', defaultSettings()) });
  const rehearsing = () => isRehearsal(alarm.current());
  const alarmOn = () => isActive(alarm.current());
  return new Map([
    ['GET /api/settings', async () => ({ status: 200, json: loadSettings() })],
    ['PUT /api/settings', async (req, body) => {
      const result = validateSettings(body);
      if (!result.ok) return { status: 400, json: { error: result.error } };
      store.write('settings', result.value);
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
      alarm.heartbeat(body?.hidden === true);
      return { status: 200, json: alarm.current() };
    }],
    ['POST /api/ui/heartbeat', async () => {
      lifetime.uiBeat();
      return { status: 200, json: tools.appWindow.beat() };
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
        if (due) await arming.skip().catch((error) => console.error('skipping the alarm failed:', error.message));
      }
      lifetime.exit();
      return { status: 200, json: {} };
    }],
    // 503 means no vision model is configured, 502 that it failed; either way the page falls back to a stretch prompt.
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
      return error ? { status: 400, json: { error } } : { status: 200, json: room };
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
      return error ? { status: 400, json: { error } } : { status: 200, json: trip };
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
    ['GET /api/checks', async () => ({ status: 200, json: await tools.collectChecks() })],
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
    // Sets the alarm volume so the page's playback is what the morning will sound like.
    ['POST /api/checks/sound', async () => {
      try {
        await tools.system.prepareAudio();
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
    // Sleeping the laptop mid-alarm would silence it.
    ['POST /api/checks/sleep-test', async () => {
      if (isActive(alarm.current())) return { status: 409, json: { error: 'an alarm is ringing' } };
      try {
        await tools.system.sleepTest();
      } catch (error) {
        return { status: 502, json: { error: error.message } };
      }
      return { status: 200, json: {} };
    }],
    // The page names the session it ran, so a page left over from a rehearsal cannot pass the morning that replaced it.
    ['POST /api/alarm/pass', async (req, body) => {
      if (typeof body?.startedAt !== 'string' || body.startedAt !== alarm.current()?.startedAt) return { status: 409, json: { error: 'That alarm is over.' } };
      return { status: 200, json: await alarm.pass() };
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
  // Never awaited and never throws: the alarm must not wait for the model, and the bed check falls back to a stretch without it.
  const vision = {
    async warm() {
      try {
        const model = store.read('settings', defaultSettings()).visionModel;
        if (model) store.write('vision-warmup', { model, ms: await ollama.warm(model), at: clock.now().toISOString() });
      } catch (error) {
        console.error('vision warm-up failed:', error.message);
      }
    },
    release: () => ollama.release(),
  };
  try {
    await serveAlarm(PORT, (server) => {
      const { appWindow } = liveTools;
      const onChange = (before, after) => {
        const notice = endNotice(before, after);
        if (notice) appWindow.sessionEnded(before.startedAt, notice);
        // What the alarm played is drawn into the next pass once it is over, so the next alarm finds it ready. A songs
        // folder that can't be read must not stand in the way of the alarm ending.
        if (!isActive(before) || isActive(after)) return;
        try {
          readMusic(false);
        } catch (error) {
          console.error('settling the songs failed:', error.message);
        }
      };
      const alarm = new AlarmController({ system, store, clock, vision, onChange });
      const arming = new Arming({ store, alarm, system, vision, clock });
      // An Ollama this app started must not outlive it. A tick can ask again while the release is still under way.
      let exiting = false;
      // A quit that ended a session must not open the app window on a server about to stop.
      let quitting = false;
      const exitNow = async () => {
        if (exiting) return;
        exiting = true;
        server.close();
        await vision.release();
        process.exit(0);
      };
      const lifetime = {
        uiBeat: () => (lastUiBeatAt = clock.now()),
        exit: () => {
          quitting = true;
          setTimeout(exitNow, EXIT_DELAY_MS);
        },
      };
      const tick = async () => {
        await Promise.all([alarm.tick(), arming.tick()]);
        // After the alarm's own tick, so a morning or re-check it has just started is seen before the profile is touched.
        if (!quitting) await appWindow.tick(() => isActive(alarm.current()) || awaitsAlarm(store.readSafely('armed', null), clock.now()));
        const now = clock.now();
        if (shouldExit({ session: alarm.current(), armed: store.readSafely('armed', null), now, lastUiBeatAt, startedAt })) await exitNow();
      };
      setInterval(() => tick().catch(console.error), TICK_MS);
      arming.boot().catch(console.error);
      return createRoutes(alarm, arming, lifetime);
    });
  } catch (error) {
    console.error(`NoSnooze did not start: ${error.message}`);
    process.exit(1);
  }
}
