import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-volume-'));
process.env.DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));
const store = await import('../server/store.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

let calls;
let reading;
let restoreFails;
let raiseGate;
let levels;
const system = {
  readVolume: async () => {
    calls.push('read');
    return reading;
  },
  prepareAudio: async (level) => {
    await raiseGate;
    calls.push('raised');
    levels.push(level);
  },
  restoreVolume: async (kept) => {
    if (restoreFails) throw new Error('no device');
    calls.push(['restored', kept]);
  },
};
const keeper = () => createVolumeKeeper({ system, store });

beforeEach(() => {
  calls = [];
  levels = [];
  reading = '0.12 True Speakers (Realtek)\r\n';
  restoreFails = false;
  raiseGate = null;
  rmSync(join(dataDir, 'volume-restore.json'), { force: true });
});

test('their level and mute are kept on disk before the volume is raised, put back, then forgotten', async () => {
  const volume = keeper();
  await volume.keep();
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
  await volume.raise();
  await volume.restore();
  assert.deepEqual(calls, ['read', 'raised', ['restored', { level: 0.12, muted: true }]]);
  assert.equal(store.read('volume-restore', null), null);
});

test('a level already kept is never replaced by a raised one', async () => {
  const volume = keeper();
  await volume.keep();
  reading = '1.00 False Speakers (Realtek)';
  await volume.keep();
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
  assert.equal(calls.filter((call) => call === 'read').length, 1);
});

test('a level kept before a restart is put back by the next start', async () => {
  await keeper().keep();
  await keeper().restore();
  assert.deepEqual(calls.at(-1), ['restored', { level: 0.12, muted: true }]);
});

test('raising asks for the level in the settings, and for full without any', async () => {
  await keeper().raise();
  store.write('settings', { alarmVolume: 0.6 });
  await keeper().raise();
  assert.deepEqual(levels, [1, 0.6]);
  rmSync(join(dataDir, 'settings.json'), { force: true });
});

test('with nothing kept, a restore changes nothing', async () => {
  await keeper().restore();
  assert.deepEqual(calls, []);
});

test('a restore that fails keeps the level for the next try', async () => {
  const volume = keeper();
  await volume.keep();
  restoreFails = true;
  await assert.rejects(volume.restore(), /no device/);
  assert.deepEqual(store.read('volume-restore'), { level: 0.12, muted: true });
  restoreFails = false;
  await volume.restore();
  assert.equal(store.read('volume-restore', null), null);
});

test('a raise still under way finishes before the restore asked after it, and a failed step never holds up the next', async () => {
  const volume = keeper();
  await volume.keep();
  let release;
  raiseGate = new Promise((resolve) => (release = resolve));
  const raising = volume.raise();
  const restoring = volume.restore();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['read']);
  release();
  await Promise.all([raising, restoring]);
  assert.deepEqual(calls.slice(1), ['raised', ['restored', { level: 0.12, muted: true }]]);
  system.readVolume = async () => { throw new Error('no device'); };
  await assert.rejects(volume.keep(), /no device/);
  await volume.restore();
});
