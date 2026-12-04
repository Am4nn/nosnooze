// The morning selfies, the only camera pictures ever kept. They stay in data\selfies under fixed names: a JPEG per
// morning's date, plus the first one's reference copy and its mark. No request ever names a path.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRehearsal, ringAt } from '../public/js/logic/active.js';
import { dateKey } from '../public/js/logic/next-alarm.js';
import { isMark } from '../public/js/logic/selfie.js';
import { log } from './log.js';
import { dataDir } from './store.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PHOTO = /^\d{4}-\d{2}-\d{2}\.jpg$/;
const REFERENCE = 'reference.jpg';
const MARK = 'mark.json';
// A photo at the camera's full size, as base64 in JSON, is over the usual 1 MB.
const MAX_BODY_BYTES = 3_000_000;
// The Done screen gives the selfie a minute from the pass; one sent later than this is not from it.
const AFTER_PASS_MS = 2 * 60_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// Four base64 characters are the first three bytes, which every JPEG starts with.
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
const BODY_KEYS = ['jpeg', 'reference', 'mark'];
// Kept out of the browser's cache, so a photo deleted here is gone from the laptop.
const NO_STORE = { 'Cache-Control': 'no-store' };
const NOT_FOUND = { status: 404, json: { error: 'no such photo' } };

const folder = () => join(dataDir(), 'selfies');

// Renamed into place, so a crash never leaves half a photo under its name.
function save(name, data) {
  const file = join(folder(), name);
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
}

// A photo's file time is when it was taken: nothing else ever writes it.
function photos() {
  let names;
  try {
    names = readdirSync(folder());
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names.filter((name) => PHOTO.test(name)).sort().map((name) => ({ date: name.slice(0, 10), at: statSync(join(folder(), name)).mtime.toISOString() }));
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// The mark, and the date of the photo the reference was taken from. A mark saved without that date, or none that can be
// read, belongs to the oldest photo. A mark without its reference photo is no reference: the next selfie sets a new one.
function readReference() {
  const { date = photos()[0]?.date ?? null, ...mark } = readJson(join(folder(), MARK)) ?? {};
  return { date, mark: isMark(mark) && existsSync(join(folder(), REFERENCE)) ? mark : null };
}

// Only the Done screen of a real morning, just after it passed: never a rehearsal, never a re-check.
const justPassedMorning = (session, nowMs) => session?.phase === 'passed' && !isRehearsal(session) && session.kind !== 'recheck' && nowMs - Date.parse(session.passedAt) <= AFTER_PASS_MS;

function bodyProblem(body) {
  if (body === null || typeof body !== 'object' || Object.keys(body).some((key) => !BODY_KEYS.includes(key))) return 'a selfie is {jpeg, reference, mark}';
  const { jpeg, reference, mark } = body;
  if (typeof jpeg !== 'string' || !BASE64.test(jpeg) || !Buffer.from(jpeg.slice(0, 4), 'base64').equals(JPEG_START)) return 'jpeg must be a JPEG in base64';
  if (reference === undefined && mark === undefined) return null;
  return reference === true && isMark(mark) ? null : 'a reference is {reference: true, mark}';
}

export function selfieRoutes({ loadSettings, alarm }) {
  return [
    ['GET /api/selfies', async () => {
      const { date, mark } = readReference();
      return { status: 200, json: { photos: photos(), reference: mark ? date : null, mark } };
    }],
    ['GET /api/selfies/:id', async (req, body, name) => (PHOTO.test(name) || name === REFERENCE ? { status: 200, file: join(folder(), name), headers: NO_STORE } : NOT_FOUND)],
    // Named by the morning's ring date, so it joins that morning's record.
    ['POST /api/selfies', Object.assign(async (req, body) => {
      if (!loadSettings().extras.selfie) return { status: 403, json: { error: 'Morning selfie is off' } };
      const session = alarm.current();
      if (!justPassedMorning(session, Date.now())) return { status: 409, json: { error: 'A selfie is taken only as a morning passes' } };
      const problem = bodyProblem(body);
      if (problem) return { status: 400, json: { error: problem } };
      const date = dateKey(new Date(ringAt(session)));
      const photo = Buffer.from(body.jpeg, 'base64');
      mkdirSync(folder(), { recursive: true });
      save(`${date}.jpg`, photo);
      if (body.reference) {
        save(REFERENCE, photo);
        save(MARK, JSON.stringify({ date, ...body.mark }));
      }
      log.info('selfie', 'saved', { date, reference: Boolean(body.reference) });
      return { status: 200, json: { date } };
    }, { maxBodyBytes: MAX_BODY_BYTES })],
    // No copy of a deleted photo is kept: the reference taken from it goes too, and the next selfie sets a new spot.
    ['DELETE /api/selfies/:id', async (req, body, date) => {
      if (!DATE.test(date) || !existsSync(join(folder(), `${date}.jpg`))) return NOT_FOUND;
      const reference = readReference().date === date;
      rmSync(join(folder(), `${date}.jpg`));
      if (reference) [REFERENCE, MARK].forEach((name) => rmSync(join(folder(), name), { force: true }));
      log.info('selfie', 'deleted', { date, reference });
      return { status: 200, json: {} };
    }],
    // The whole folder goes, so a photo left half-written by a crash goes with the rest.
    ['POST /api/selfies/delete-all', async (req, body) => {
      if (body?.confirm !== true) return { status: 400, json: { error: 'confirm must be true' } };
      rmSync(folder(), { recursive: true, force: true });
      log.info('selfie', 'deleted all');
      return { status: 200, json: {} };
    }],
  ];
}
