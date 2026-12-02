import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isActive } from '../public/js/logic/active.js';
import { AlarmController, STOP_PHRASE } from './alarm.js';
import { Arming } from './arming.js';
import { liveChecks, runChecks } from './checks.js';
import { createServer } from './http.js';
import { awaitsAlarm, shouldExit } from './lifetime.js';
import { createOllama, needsOllama, OllamaUnavailable } from './ollama.js';
import { addOwn, readOwn, removeOwn } from './own-thoughts.js';
import { addTrip, readRoom, saveRoom } from './room.js';
import { defaultSettings, nextAlarm, validateSettings } from './schedule.js';
import * as store from './store.js';
import { createSystem } from './system.js';
import { loadLibrary, nextThought } from './thoughts.js';
import { askYesNo, BED_QUESTION, findDoors } from './vision.js';

const HOST = '127.0.0.1';
const PORT = 4748;
const TICK_MS = 5000;
const CHECK_STATES = ['pass', 'fail', 'todo'];
const MAX_CHECK_RESULTS = 40;
const PAGES = new Map([['test', '/test.html'], ['camera', '/camera.html']]);
// Long enough for the response to leave before the process does.
const EXIT_DELAY_MS = 200;
const MAX_SKIPPED_STEPS = 40;
const SKIPPABLE_STEPS = ['drink', 'makeBed', 'washroom'];

const system = createSystem({ lampPort: () => store.read('settings', defaultSettings()).lampPort });
const ollama = createOllama();

const liveTools = {
  system,
  collectChecks: () => runChecks(liveChecks({ system, ollama, loadSettings: () => store.read('settings', defaultSettings()), loadArmed: () => store.read('armed', null) })),
  findDoors: needsOllama(ollama, findDoors),
};
const askBed = needsOllama(ollama, askYesNo);

// Only plain files listed in the folder qualify, so a link or a crafted name cannot reach anything outside it.
function randomSong() {
  const dir = join(store.dataDir(), 'songs');
  let songs;
  try {
    songs = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && /\.mp3$/i.test(entry.name));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  return songs.length ? join(dir, songs[Math.floor(Math.random() * songs.length)].name) : null;
}

export function createRoutes(alarm, arming, lifetime, askVision = askBed, tools = liveTools) {
  // Settings saved before a setting existed lack it, so the defaults fill the gap.
  const loadSettings = () => ({ ...defaultSettings(), ...store.read('settings', defaultSettings()) });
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
    ['GET /api/next', async () => ({ status: 200, json: { at: nextAlarm(loadSettings(), new Date())?.toISOString() ?? null } })],
    ['GET /api/alarm', async () => ({ status: 200, json: alarm.current() })],
    // Shown wherever it is asked for: the phrase is there to take effort, not to be a secret.
    ['GET /api/stop-phrase', async () => ({ status: 200, json: { phrase: STOP_PHRASE } })],
    ['GET /api/song', async () => {
      const file = randomSong();
      return file ? { status: 200, file } : { status: 404, json: { error: 'no songs' } };
    }],
    ['GET /api/thought', async () => {
      const thought = nextThought(alarm.current()?.startedAt ?? null);
      return thought ? { status: 200, json: thought } : { status: 404, json: { error: 'no thoughts' } };
    }],
    ['GET /api/thoughts', async () => ({ status: 200, json: [...readOwn().map((t) => ({ ...t, own: true })), ...loadLibrary().map((t) => ({ ...t, own: false }))] })],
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
      if (!SKIPPABLE_STEPS.includes(body?.step)) return { status: 400, json: { error: `step must be one of ${SKIPPABLE_STEPS.join(', ')}` } };
      const { skipped } = store.read('skipped-steps', { skipped: [] });
      store.write('skipped-steps', { skipped: [...skipped, { step: body.step, at: new Date().toISOString() }].slice(-MAX_SKIPPED_STEPS) });
      return { status: 200, json: {} };
    }],
    ['GET /api/room', async () => ({ status: 200, json: readRoom() })],
    ['PUT /api/room', async (req, body) => {
      const { room, error } = saveRoom(body, new Date());
      return error ? { status: 400, json: { error } } : { status: 200, json: room };
    }],
    // Only the boxes come back; the picture is passed in memory and never kept. Errors are worded for Camera setup.
    ['POST /api/room/doors', async (req, body) => {
      const model = loadSettings().visionModel;
      if (!model) return { status: 503, json: { error: 'Vision model not set up' } };
      const { imageBase64, width, height } = body ?? {};
      if (typeof imageBase64 !== 'string' || !imageBase64 || ![width, height].every((v) => Number.isInteger(v) && v > 0)) {
        return { status: 400, json: { error: 'imageBase64, width and height are required' } };
      }
      try {
        return { status: 200, json: { doors: await tools.findDoors({ model, imageBase64, width, height }) } };
      } catch (error) {
        return error instanceof OllamaUnavailable ? { status: 503, json: { error: error.message } } : { status: 502, json: { error: "The local AI didn't answer" } };
      }
    }],
    ['POST /api/room/trips', async (req, body) => {
      const { trip, error } = addTrip(body);
      return error ? { status: 400, json: { error } } : { status: 200, json: trip };
    }],
    ['GET /api/checks', async () => ({ status: 200, json: await tools.collectChecks() })],
    // Test tonight and Settings open in different Chrome profiles, so the last run is kept here for Settings to show.
    ['GET /api/checks/last', async () => ({ status: 200, json: store.read('checks-last', null) })],
    ['PUT /api/checks/last', async (req, body) => {
      const results = body?.results;
      const valid = Array.isArray(results) && results.length <= MAX_CHECK_RESULTS && results.every((r) => typeof r?.id === 'string' && CHECK_STATES.includes(r.state));
      if (!valid) return { status: 400, json: { error: 'results must be a list of {id, state}' } };
      const last = { at: new Date().toISOString(), results: results.map(({ id, state }) => ({ id, state })) };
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
    // Opened by the server so they land in the alarm's Chrome profile, where the camera grant has to live; never while an alarm has the camera.
    ['POST /api/open', async (req, body) => {
      const path = PAGES.get(body?.page);
      if (!path) return { status: 400, json: { error: 'page must be test or camera' } };
      if (isActive(alarm.current())) return { status: 409, json: { error: 'an alarm is ringing' } };
      try {
        await tools.system.openPage(path);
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
    ['POST /api/alarm/pass', async () => ({ status: 200, json: await alarm.pass() })],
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
      const alarm = new AlarmController({ system, store, clock, vision });
      const arming = new Arming({ store, alarm, system, vision, clock });
      // An Ollama this app started must not outlive it. A tick can ask again while the release is still under way.
      let exiting = false;
      const exitNow = async () => {
        if (exiting) return;
        exiting = true;
        server.close();
        await vision.release();
        process.exit(0);
      };
      const lifetime = { uiBeat: () => (lastUiBeatAt = clock.now()), exit: () => setTimeout(exitNow, EXIT_DELAY_MS) };
      const tick = async () => {
        await Promise.all([alarm.tick(), arming.tick()]);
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
