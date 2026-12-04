import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-serve-'));
process.env.DATA_DIR = dataDir;
after(() => rmSync(dataDir, { recursive: true, force: true }));
const { serveAlarm } = await import('../server/main.js');
const { AlarmController } = await import('../server/alarm.js');
const { Arming } = await import('../server/arming.js');
const store = await import('../server/store.js');
const { createVolumeKeeper } = await import('../server/volume-keeper.js');

const files = () => ['armed', 'session'].map((name) => readFileSync(join(dataDir, `${name}.json`), 'utf8'));

test('a second instance on a taken port never builds its alarm, so the armed time and session stay as they are', async () => {
  // Due ten minutes ago, so an alarm that did get built would ring and move both files on.
  store.write('armed', { at: new Date(Date.now() - 10 * 60_000).toISOString() });
  store.write('session', { kind: 'morning', phase: 'stopped', startedAt: '2026-12-01T06:30:00.000Z', endedAt: '2026-12-01T06:40:00.000Z' });
  const before = files();
  const first = await serveAlarm(0, () => new Map());
  const calls = [];
  const system = { keepAwake: () => calls.push('keepAwake'), backupSound: () => {}, keepDisplayOn: () => calls.push('keepDisplayOn'), prepareAudio: async () => {}, lamp: async () => {}, openAlarmPage: async () => calls.push('openAlarmPage'), syncTasks: async () => calls.push('syncTasks') };
  const vision = { warm: () => calls.push('warm'), release: () => {} };
  const clock = { now: () => new Date() };
  try {
    const second = serveAlarm(first.address().port, () => {
      const alarm = new AlarmController({ system, store, clock, vision, volume: createVolumeKeeper({ system, store }) });
      new Arming({ store, alarm, system, vision, clock }).boot();
      return new Map();
    });
    await assert.rejects(second, { code: 'EADDRINUSE' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, []);
    assert.deepEqual(files(), before);
  } finally {
    first.close();
  }
});

test('the instance that gets the port builds its alarm and serves its routes', async () => {
  const server = await serveAlarm(0, () => new Map([['GET /api/ping', async () => ({ status: 200, json: { pong: true } })]]));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/ping`);
    assert.deepEqual(await res.json(), { pong: true });
  } finally {
    server.close();
  }
});
