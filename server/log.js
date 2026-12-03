// One JSON line per event in data\logs\YYYY-MM-DD.log, so a morning or a test can be gone over afterwards. Nothing that
// logs may fail because of it: a line that can't be written is dropped.
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dataDir } from './store.js';

const KEEP_DAYS = 14;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.log$/;
// The user's folder carries their name.
const HOME = new RegExp(homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

const logDir = () => join(dataDir(), 'logs');
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const withoutHome = (text) => text.replace(HOME, '~');
// An error is kept with its stack, since an unexpected one is only worth logging with where it came from.
const shown = (key, value) => (value instanceof Error ? withoutHome(value.stack ?? String(value)) : typeof value === 'string' ? withoutHome(value) : value);

let written = Promise.resolve();

// A logs folder removed while the app runs is made again, but never the data folder around it: a line that arrives after
// that is gone is dropped rather than bringing it back.
async function append(file, line) {
  try {
    await appendFile(file, line);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await mkdir(logDir());
    await appendFile(file, line);
  }
}

// Lines are chained, so they land in the order they were logged. A field never takes the place of the line's own four.
function write(level, area, event, fields) {
  try {
    const now = new Date();
    const head = { at: now.toISOString(), level, area, event };
    const line = `${JSON.stringify({ ...head, ...fields, ...head }, shown)}\n`;
    const file = join(logDir(), `${dayOf(now)}.log`);
    written = written.then(() => append(file, line)).catch(() => {});
  } catch {
    // A field that can't be written as JSON loses its line, never the caller its work.
  }
}

export const log = {
  info: (area, event, fields) => write('info', area, event, fields),
  warn: (area, event, fields) => write('warn', area, event, fields),
  error: (area, event, fields) => write('error', area, event, fields),
};

// Waited for before the process exits, so its last lines are not lost.
export const logsWritten = () => written;

// Run at start: makes the folder for the first line and deletes the days older than the last two weeks.
export function prepareLogs() {
  const now = new Date();
  const oldestKept = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (KEEP_DAYS - 1)));
  try {
    mkdirSync(logDir(), { recursive: true });
    for (const name of readdirSync(logDir())) {
      const day = name.match(DAY_FILE)?.[1];
      if (day && day < oldestKept) rmSync(join(logDir(), name), { force: true });
    }
  } catch {
    // A file in use is tidied at a later start; a folder that can't be made leaves its lines dropped.
  }
}
