import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveChecks, runChecks } from '../server/checks.js';
import { boxPolygon } from '../public/js/logic/room.js';
import { defaultSettings } from '../server/schedule.js';

const NOW = new Date(2026, 11, 2, 22, 0);
const ALARM = new Date(2026, 11, 3, 6, 30);

const powercfg = (ac) => `  Power Setting GUID: 1234\n    Current AC Power Setting Index: 0x${ac.toString(16).padStart(8, '0')}\n    Current DC Power Setting Index: 0x00000000\n`;
const DOOR = { points: boxPolygon({ x: 0.45, y: 0.2, w: 0.1, h: 0.4 }), name: 'Other' };
const MAPPED = { bed: boxPolygon({ x: 0.1, y: 0.5, w: 0.4, h: 0.3 }), doors: [{ points: boxPolygon({ x: 0.05, y: 0.2, w: 0.1, h: 0.4 }), name: 'Balcony' }, DOOR], washroom: 1, moved: false, source: 'auto', updatedAt: null };
const ringXml = (start, wake = true, enabled = true) => `<Task><Triggers><TimeTrigger><StartBoundary>${start}</StartBoundary><Enabled>${enabled}</Enabled></TimeTrigger></Triggers><Settings><WakeToRun>${wake}</WakeToRun></Settings></Task>`;

function deps(overrides = {}) {
  const outputs = { CONSOLELOCK: powercfg(0), RTCWAKE: powercfg(1), LIDACTION: powercfg(0), ring: ringXml('2026-12-03T06:28:00') };
  const merged = { ...outputs, ...overrides.outputs };
  return {
    loadSettings: () => ({ ...defaultSettings(), visionModel: 'moondream', ...overrides.settings }),
    loadArmedAt: () => ALARM,
    now: NOW,
    run: async (cmd, args) => {
      const key = cmd === 'powercfg' ? args.at(-1) : 'ring';
      if (merged[key] instanceof Error) throw merged[key];
      return { stdout: merged[key] };
    },
    readVolume: async () => '0.80 False Speakers (Realtek)',
    songs: () => ['wake.mp3'],
    ollamaModels: async () => [{ name: 'moondream:latest', digest: 'abc' }],
    pinnedDigest: () => undefined,
    loadWarmup: () => null,
    loadSkippedBedChecks: () => [],
    loadRoom: () => MAPPED,
    loadTrips: () => [],
    ...overrides.deps,
  };
}

const byId = (results, id) => results.find((check) => check.id === id);

test('a healthy setup passes every check, in order, with the lamp skipped', async () => {
  const results = await runChecks(deps());
  assert.deepEqual(results.map((c) => c.id), ['nextAlarm', 'ringTask', 'wakeTimers', 'signIn', 'lid', 'songs', 'volume', 'vision', 'room', 'lamp']);
  assert.ok(results.every((c) => c.ok), JSON.stringify(results));
  assert.match(byId(results, 'lamp').detail, /no lamp/i);
  // The page shows the time itself, as a human date; a locale-formatted stamp here would contradict it.
  assert.equal(byId(results, 'nextAlarm').detail, 'Armed, within the next 7 days');
});

test('sign-in required after wake (CONSOLELOCK 0x00000001) fails with the setup hint', async () => {
  const signIn = byId(await runChecks(deps({ outputs: { CONSOLELOCK: powercfg(1) } })), 'signIn');
  assert.equal(signIn.ok, false);
  assert.equal(signIn.detail, String.raw`Run windows\setup.ps1 as admin`);
});

test('wake timers off (RTCWAKE 0) fails with the setup hint', async () => {
  const wakeTimers = byId(await runChecks(deps({ outputs: { RTCWAKE: powercfg(0) } })), 'wakeTimers');
  assert.equal(wakeTimers.ok, false);
  assert.equal(wakeTimers.detail, String.raw`Run windows\setup.ps1 as admin`);
});

test('a lid that sleeps the laptop when closed (LIDACTION 0x00000001) fails with the setup hint', async () => {
  const lid = byId(await runChecks(deps({ outputs: { LIDACTION: powercfg(1) } })), 'lid');
  assert.equal(lid.ok, false);
  assert.equal(lid.detail, String.raw`Run windows\setup.ps1 as admin`);
  assert.equal(byId(await runChecks(deps()), 'lid').ok, true);
});

test('power settings are read with the hidden ones included, since Windows hides the lid and sign-in settings', async () => {
  const queries = [];
  const base = deps();
  await runChecks({ ...base, run: async (cmd, args) => (cmd === 'powercfg' && queries.push(args), base.run(cmd, args)) });
  assert.deepEqual(queries.map((args) => args.join(' ')).sort(), ['/qh SCHEME_CURRENT SUB_BUTTONS LIDACTION', '/qh SCHEME_CURRENT SUB_NONE CONSOLELOCK', '/qh SCHEME_CURRENT SUB_SLEEP RTCWAKE']);
});

test('a ring task at 06:20 for a 06:30 alarm is not ok', async () => {
  const ringTask = byId(await runChecks(deps({ outputs: { ring: ringXml('2026-12-03T06:20:00') } })), 'ringTask');
  assert.equal(ringTask.ok, false);
  assert.match(ringTask.detail, /06:28/);
});

test('a ring task without WakeToRun is not ok', async () => {
  const ringTask = byId(await runChecks(deps({ outputs: { ring: ringXml('2026-12-03T06:28:00', false) } })), 'ringTask');
  assert.equal(ringTask.ok, false);
  assert.match(ringTask.detail, /wake/i);
});

test('a missing ring task is not ok', async () => {
  const ringTask = byId(await runChecks(deps({ outputs: { ring: new Error('ERROR: The system cannot find the file specified.') } })), 'ringTask');
  assert.equal(ringTask.ok, false);
  assert.match(ringTask.detail, /not registered/i);
});

test('no armed alarm fails nextAlarm and ringTask', async () => {
  const results = await runChecks(deps({ deps: { loadArmedAt: () => null } }));
  assert.equal(byId(results, 'nextAlarm').ok, false);
  assert.equal(byId(results, 'ringTask').ok, false);
});

test('an alarm more than 7 days away fails nextAlarm', async () => {
  const far = new Date(2026, 11, 20, 6, 30);
  const nextAlarm = byId(await runChecks(deps({ deps: { loadArmedAt: () => far } })), 'nextAlarm');
  assert.equal(nextAlarm.ok, false);
});

test('a folder without songs fails songs; mp3, m4a, ogg and wav files all count', async () => {
  assert.deepEqual(byId(await runChecks(deps({ deps: { songs: () => ['notes.txt'] } })), 'songs'), { id: 'songs', ok: false, detail: 'No songs in the songs folder' });
  assert.equal(byId(await runChecks(deps({ deps: { songs: () => ['a.MP3', 'b.m4a', 'c.ogg', 'd.wav'] } })), 'songs').detail, '4 songs');
});

test('volume names the device and the level the alarm sets, and fails when muted or silent', async () => {
  const good = byId(await runChecks(deps({ deps: { readVolume: async () => '0.12 False Speakers (Realtek)' } })), 'volume');
  assert.equal(good.detail, 'Speakers (Realtek) · alarm at 100%');
  assert.equal(byId(await runChecks(deps({ deps: { readVolume: async () => '0.12 False Speakers (Realtek)' }, settings: { alarmVolume: 0.6 } })), 'volume').detail, 'Speakers (Realtek) · alarm at 60%');
  const muted = byId(await runChecks(deps({ deps: { readVolume: async () => '0.80 True Speakers (Realtek)' } })), 'volume');
  assert.equal(muted.ok, false);
  assert.match(muted.detail, /muted/i);
  const failed = byId(await runChecks(deps({ deps: { readVolume: async () => { throw new Error('no device'); } } })), 'volume');
  assert.equal(failed.ok, false);
});

test('a volume reading with no level says it could not be read, not that the sound is off', async () => {
  for (const reading of ['', 'error False Speakers (Realtek)']) {
    assert.deepEqual(byId(await runChecks(deps({ deps: { readVolume: async () => reading } })), 'volume'), { id: 'volume', ok: false, detail: 'The volume could not be read' }, reading);
  }
});

test('vision: empty model, Ollama down, model missing, digest checks', async () => {
  const empty = byId(await runChecks(deps({ settings: { visionModel: '' } })), 'vision');
  assert.equal(empty.ok, false);
  assert.equal(empty.detail, 'Vision model not set up \u2014 bed check falls back to a stretch');
  const down = byId(await runChecks(deps({ deps: { ollamaModels: async () => { throw new Error('Ollama is not installed'); } } })), 'vision');
  assert.equal(down.ok, false);
  assert.equal(down.detail, 'Ollama is not installed');
  const missing = byId(await runChecks(deps({ deps: { ollamaModels: async () => [{ name: 'other:latest', digest: 'x' }] } })), 'vision');
  assert.equal(missing.ok, false);
  const unpinned = byId(await runChecks(deps()), 'vision');
  assert.equal(unpinned.ok, true);
  assert.match(unpinned.detail, /digest not pinned yet/);
  const pinned = byId(await runChecks(deps({ deps: { pinnedDigest: () => 'abc' } })), 'vision');
  assert.equal(pinned.ok, true);
  const wrong = byId(await runChecks(deps({ deps: { pinnedDigest: () => 'zzz' } })), 'vision');
  assert.equal(wrong.ok, false);
  assert.match(wrong.detail, /digest/);
});

test('vision says how long the last warm-up took to load the model', async () => {
  const quick = byId(await runChecks(deps({ deps: { loadWarmup: () => ({ model: 'moondream', ms: 800 }) } })), 'vision');
  assert.equal(quick.ok, true);
  assert.equal(quick.detail, 'Loaded in 0.8 s · moondream, digest not pinned yet');
  const slow = byId(await runChecks(deps({ deps: { pinnedDigest: () => 'abc', loadWarmup: () => ({ model: 'moondream', ms: 41_400 }) } })), 'vision');
  assert.equal(slow.detail, 'Loaded in 41 s · moondream');
  const otherModel = byId(await runChecks(deps({ deps: { pinnedDigest: () => 'abc', loadWarmup: () => ({ model: 'llava', ms: 900 }) } })), 'vision');
  assert.equal(otherModel.detail, 'moondream ready');
});

test('vision says how often this week a bed check gave way to a stretch', async () => {
  const skipped = ['2026-11-20T06:40:00Z', '2026-11-30T06:41:00Z', '2026-12-02T06:45:00Z'];
  const vision = byId(await runChecks(deps({ deps: { pinnedDigest: () => 'abc', loadSkippedBedChecks: () => skipped } })), 'vision');
  assert.equal(vision.ok, true);
  assert.equal(vision.detail, 'moondream ready · bed check skipped 2× this week');
});

test('the default vision model is the one whose digest is pinned', () => {
  const { pinnedDigest } = liveChecks({ system: {}, ollama: {}, loadSettings: defaultSettings, loadArmed: () => null });
  assert.equal(defaultSettings().visionModel, 'qwen2.5vl:3b');
  assert.equal(pinnedDigest('qwen2.5vl:3b'), 'fb90415cde1ef08aa669ae74b082d49b158729b6db1ab183c941417d507e71a1');
});

test('the room map passes with a bed and a washroom door on a camera that has not moved', async () => {
  const room = byId(await runChecks(deps()), 'room');
  assert.equal(room.ok, true);
});

test('the room map fails without a bed, without a washroom door, or after the camera moved', async () => {
  const detail = async (map) => {
    const room = byId(await runChecks(deps({ deps: { loadRoom: () => ({ ...MAPPED, ...map }) } })), 'room');
    assert.equal(room.ok, false);
    return room.detail;
  };
  assert.equal(await detail({ bed: null }), 'No bed found yet');
  assert.equal(await detail({ washroom: null }), 'Washroom door not set');
  assert.equal(await detail({ moved: true }), 'The camera moved since the room was mapped');
});

test('the room map fails when most recent exits were away from the washroom door', async () => {
  const at = (x) => ({ exit: { x, y: 0.4 }, back: { x, y: 0.4 } });
  const check = async (trips) => byId(await runChecks(deps({ deps: { loadTrips: () => trips } })), 'room');
  assert.equal((await check([at(0.1), at(0.1)])).ok, true);
  assert.equal((await check([at(0.5), at(0.1), at(0.5), at(0.5)])).ok, true);
  const missed = await check([at(0.5), at(0.1), at(0.1), at(0.12), at(0.5), at(0.1)]);
  assert.equal(missed.ok, false);
  assert.equal(missed.detail, '4 of your last 5 exits were away from the washroom door');
});

test('lamp reports the configured port', async () => {
  const lamp = byId(await runChecks(deps({ settings: { lampPort: 'COM5' } })), 'lamp');
  assert.equal(lamp.ok, true);
  assert.match(lamp.detail, /COM5/);
});

test('one failing check never hides the others', async () => {
  const results = await runChecks(deps({ outputs: { CONSOLELOCK: new Error('powercfg missing') } }));
  assert.equal(results.length, 10);
  assert.equal(byId(results, 'signIn').ok, false);
  assert.equal(byId(results, 'songs').ok, true);
});

test('an alarm time that has already passed fails nextAlarm', async () => {
  const past = byId(await runChecks(deps({ deps: { loadArmedAt: () => new Date(2026, 11, 2, 6, 30) } })), 'nextAlarm');
  assert.equal(past.ok, false);
  assert.match(past.detail, /passed/);
});

test('a disabled ring task is not ok', async () => {
  const ringTask = byId(await runChecks(deps({ outputs: { ring: ringXml('2026-12-03T06:28:00', true, false) } })), 'ringTask');
  assert.equal(ringTask.ok, false);
  assert.match(ringTask.detail, /disabled/);
});

test('unreadable settings, armed file and vendor lock fail their rows but still return every row', async () => {
  const broken = () => { throw new SyntaxError('Unexpected token'); };
  const results = await runChecks(deps({ deps: { loadSettings: broken, loadArmedAt: broken, pinnedDigest: broken, loadRoom: broken } }));
  assert.equal(results.length, 10);
  for (const id of ['nextAlarm', 'ringTask', 'vision', 'room', 'lamp']) assert.equal(byId(results, id).ok, false, id);
  assert.equal(byId(results, 'songs').ok, true);
  const lockOnly = await runChecks(deps({ deps: { pinnedDigest: broken } }));
  assert.equal(byId(lockOnly, 'vision').ok, false);
  assert.equal(lockOnly.length, 10);
});

test('an unreadable armed time fails nextAlarm', async () => {
  const nextAlarm = byId(await runChecks(deps({ deps: { loadArmedAt: () => new Date('garbage') } })), 'nextAlarm');
  assert.equal(nextAlarm.ok, false);
  assert.match(nextAlarm.detail, /unreadable/);
});
