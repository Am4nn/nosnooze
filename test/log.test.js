import { test, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-log-'));
process.env.DATA_DIR = dataDir;
const { log, logsWritten, prepareLogs } = await import('../server/log.js');
const { defaultRun } = await import('../server/system.js');

const logDir = join(dataDir, 'logs');
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const lines = (day = dayOf(new Date())) => readFileSync(join(logDir, `${day}.log`), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const withoutTimes = ({ at, ms, ...rest }) => rest;

beforeEach(() => rmSync(logDir, { recursive: true, force: true }));
after(() => rmSync(dataDir, { recursive: true, force: true }));

test('each event is one JSON line: time, level, area and event first, then its fields, in the order logged', async () => {
  log.info('server', 'start', { port: 4748 });
  log.warn('session', 'page silent');
  log.error('api', 'request', { route: 'GET /api/alarm', status: 500 });
  await logsWritten();
  const written = lines();
  assert.deepEqual(written.map(withoutTimes), [
    { level: 'info', area: 'server', event: 'start', port: 4748 },
    { level: 'warn', area: 'session', event: 'page silent' },
    { level: 'error', area: 'api', event: 'request', route: 'GET /api/alarm', status: 500 },
  ]);
  assert.deepEqual(Object.keys(written[0]).slice(0, 4), ['at', 'level', 'area', 'event']);
  assert.ok(Math.abs(Date.parse(written[0].at) - Date.now()) < 5000);
});

test("a field never takes the place of the line's own time, level, area or event", async () => {
  log.info('arming', 'armed', { at: '2026-12-04T01:00:00.000Z', level: 'error', area: 'x', event: 'y', alarmAt: '2026-12-04T01:00:00.000Z' });
  await logsWritten();
  const [line] = lines();
  assert.deepEqual(withoutTimes(line), { level: 'info', area: 'arming', event: 'armed', alarmAt: '2026-12-04T01:00:00.000Z' });
  assert.ok(Math.abs(Date.parse(line.at) - Date.now()) < 5000);
});

test("a line goes to the file named for that day on this laptop's clock", async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 3, 23, 59, 30) });
  try {
    log.info('session', 'phase', { to: 'ringing' });
    mock.timers.setTime(new Date(2026, 11, 4, 0, 0, 30).getTime());
    log.info('session', 'phase', { to: 'passed' });
    await logsWritten();
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual(readdirSync(logDir).sort(), ['2026-12-03.log', '2026-12-04.log']);
  assert.equal(lines('2026-12-03')[0].at, new Date(2026, 11, 3, 23, 59, 30).toISOString());
  assert.equal(lines('2026-12-04')[0].to, 'passed');
});

test('on start the last 14 days are kept and older day files are deleted', () => {
  mkdirSync(logDir);
  for (const name of ['2026-11-01.log', '2026-11-19.log', '2026-11-20.log', '2026-12-03.log', 'notes.txt']) writeFileSync(join(logDir, name), '');
  mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 3, 10, 0) });
  try {
    prepareLogs();
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual(readdirSync(logDir).sort(), ['2026-11-20.log', '2026-12-03.log', 'notes.txt']);
});

test('on start the folder is made, even when the data folder is new, so the first line has a place', async () => {
  rmSync(dataDir, { recursive: true });
  prepareLogs();
  log.info('server', 'start');
  await logsWritten();
  assert.equal(lines().length, 1);
});

test('a line that arrives after the data folder was removed is dropped, never making it again', async () => {
  rmSync(dataDir, { recursive: true });
  log.info('server', 'stop');
  await logsWritten();
  assert.throws(() => readdirSync(dataDir), { code: 'ENOENT' });
  mkdirSync(dataDir);
});

test('a line that cannot be written is dropped without throwing, and the lines after it are written', async () => {
  writeFileSync(logDir, 'a file where the folder should be');
  assert.doesNotThrow(() => log.info('server', 'start'));
  assert.doesNotThrow(() => log.info('server', 'start', { odd: 1n }));
  await logsWritten();
  rmSync(logDir);
  log.info('server', 'stop');
  await logsWritten();
  assert.deepEqual(lines().map(withoutTimes), [{ level: 'info', area: 'server', event: 'stop' }]);
});

test("the user's folder never reaches the log, and an error is written with its stack", async () => {
  log.warn('session', 'failed', { error: `ENOENT: open '${homedir()}\\Music\\a.mp3'` });
  log.error('server', 'tick failed', { error: new Error('boom') });
  await logsWritten();
  const [failed, thrown] = lines();
  assert.equal(failed.error, "ENOENT: open '~\\Music\\a.mp3'");
  assert.match(thrown.error, /^Error: boom\n\s+at /);
});

test('a helper call that fails is logged with its command, arguments, exit code, time and error output', async () => {
  const script = "process.stderr.write('ERROR: The system cannot find the file specified.'); process.exit(1)";
  await assert.rejects(defaultRun(process.execPath, ['-e', script, String.raw`C:\Users\someone\NoSnooze\data\tasks\Ring.xml`]));
  await logsWritten();
  const [failed] = lines();
  assert.deepEqual(withoutTimes(failed), { level: 'warn', area: 'system', event: 'run', cmd: 'node.exe', args: ['-e', script, 'Ring.xml'], exit: 1, stderr: 'ERROR: The system cannot find the file specified.' });
  assert.ok(Number.isInteger(failed.ms) && failed.ms >= 0);
});

test('a helper call that fails with an answer it expects is logged as info, and one that fails otherwise still warns', async () => {
  const script = (text) => `process.stderr.write('${text}'); process.exit(1)`;
  const expected = /cannot find/i;
  await assert.rejects(defaultRun(process.execPath, ['-e', script('ERROR: The system cannot find the file specified.')], { expected }));
  await assert.rejects(defaultRun(process.execPath, ['-e', script('ERROR: Access is denied.')], { expected }));
  await logsWritten();
  assert.deepEqual(lines().map(({ level, stderr }) => [level, stderr]), [['info', 'ERROR: The system cannot find the file specified.'], ['warn', 'ERROR: Access is denied.']]);
});
