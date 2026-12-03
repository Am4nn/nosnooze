import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
// Read lazily so tests can point each run at a temp folder.
export const dataDir = () => process.env.DATA_DIR ?? defaultDir;

export function read(name, fallback) {
  try {
    return JSON.parse(readFileSync(join(dataDir(), `${name}.json`), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

// For the files the alarm starts from: a damaged one is reported and read as missing, so the app still starts.
export function readSafely(name, fallback) {
  try {
    return read(name, fallback);
  } catch (error) {
    console.error(`${name}.json is unreadable and is treated as missing: ${error.message}`);
    return fallback;
  }
}

export function remove(name) {
  rmSync(join(dataDir(), `${name}.json`), { force: true });
}

// Rename is atomic, so a crash mid-write never leaves a half-written file.
export function write(name, value) {
  mkdirSync(dataDir(), { recursive: true });
  const file = join(dataDir(), `${name}.json`);
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2));
  renameSync(temp, file);
}
