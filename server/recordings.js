// Recordings of the alarm's camera, kept so the tracking can be tuned and tested on real mornings: each session's picture,
// small, as WebM, and per frame what the models found and what the page made of it, as gzipped JSON lines (see
// public/js/logic/recording.js). They stay in data\recordings, named by the session's start, for 14 days. No route serves
// them and no request names a path; the page only appends to the session ringing now.
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isActive } from '../public/js/logic/active.js';
import { log } from './log.js';
import { dataDir } from './store.js';

const KEEP_MS = 14 * 24 * 3_600_000;
// A recording never fills the laptop's disk: it stops while the drive has less than this free, or once the recordings
// take this much, about a month of mornings.
const MIN_FREE_BYTES = 2 * 1024 ** 3;
const MAX_FOLDER_BYTES = 3 * 1024 ** 3;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// The first bytes of every WebM file, the EBML header's id.
const WEBM_START = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
const MAX_LINES = 2000;
const OVER = { status: 409, json: { error: 'That alarm is over.' } };
// An alarm's end stops its camera, and only then does the browser hand over the video's last piece.
const LAST_PIECE_MS = 30_000;
const recordable = (session) => isActive(session) || Date.now() - Date.parse(session.endedAt) <= LAST_PIECE_MS;

const folder = () => join(dataDir(), 'recordings');
// A session's start is an ISO time, whose colons Windows does not allow in a file name.
const baseName = (startedAt) => startedAt.replaceAll(':', '-');
// A camera opened again in the same session starts a new video, since a WebM file has one header.
const videoFile = (startedAt, part) => join(folder(), `${baseName(startedAt)}${part ? `.${part}` : ''}.webm`);
const isLine = (line) => line !== null && typeof line === 'object' && !Array.isArray(line) && Number.isFinite(line.t);
const names = () => {
  try {
    return readdirSync(folder());
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
};

// Free space on the data drive and the space the recordings take, in bytes.
export function recordingSpace() {
  const { bavail, bsize } = statfsSync(dataDir());
  const used = names().reduce((sum, name) => sum + (statSync(join(folder(), name), { throwIfNoEntry: false })?.size ?? 0), 0);
  return { free: bavail * bsize, used };
}

// Older than two weeks by when they were last written to, run at start and daily. A file still open or already gone is
// left for the next run.
export function pruneRecordings(nowMs) {
  let pruned = 0;
  for (const name of names()) {
    try {
      if (nowMs - statSync(join(folder(), name)).mtimeMs <= KEEP_MS) continue;
      rmSync(join(folder(), name));
      pruned += 1;
    } catch (error) {
      if (error.code !== 'EBUSY' && error.code !== 'ENOENT') log.warn('recordings', 'prune skipped', { error: error.code });
    }
  }
  if (pruned) log.info('recordings', 'pruned', { files: pruned });
}

// `space` reads recordingSpace's numbers.
export function recordingRoutes({ loadSettings, alarm, space }) {
  // The session on when every recording was deleted records nothing more, so they stay deleted.
  let deletedDuring = null;
  const refusal = (body) => {
    if (!loadSettings().recordCamera) return { status: 403, json: { error: 'Recording is off' } };
    const session = alarm.current();
    if (typeof body?.startedAt !== 'string' || body.startedAt !== session?.startedAt || !recordable(session)) return OVER;
    if (body.startedAt === deletedDuring) return { status: 410, json: { error: 'The recordings were deleted' } };
    const { free, used } = space();
    return free < MIN_FREE_BYTES || used > MAX_FOLDER_BYTES ? { status: 507, json: { error: 'No room for recordings' } } : null;
  };
  return [
    ['POST /api/recordings/frames', async (req, body) => {
      const refused = refusal(body);
      if (refused) return refused;
      const { lines } = body;
      if (!Array.isArray(lines) || !lines.length || lines.length > MAX_LINES || !lines.every(isLine)) return { status: 400, json: { error: `lines must be 1 to ${MAX_LINES} objects with a time t` } };
      mkdirSync(folder(), { recursive: true });
      // Each batch is a gzip member of its own, and gzip files joined end to end read back as one.
      appendFileSync(join(folder(), `${baseName(body.startedAt)}.jsonl.gz`), gzipSync(`${lines.map((line) => JSON.stringify(line)).join('\n')}\n`));
      return { status: 200, json: {} };
    }],
    // A video's first piece, which carries its header, starts the next file and is answered with its number; the pieces
    // after it name that number.
    ['POST /api/recordings/video', async (req, body) => {
      const refused = refusal(body);
      if (refused) return refused;
      const { part, chunk } = body;
      if (typeof chunk !== 'string' || !BASE64.test(chunk)) return { status: 400, json: { error: 'chunk must be base64' } };
      const bytes = Buffer.from(chunk, 'base64');
      if (part === undefined) {
        if (!bytes.subarray(0, WEBM_START.length).equals(WEBM_START)) return { status: 400, json: { error: 'a video starts with its WebM header' } };
        mkdirSync(folder(), { recursive: true });
        let next = 0;
        while (existsSync(videoFile(body.startedAt, next))) next += 1;
        writeFileSync(videoFile(body.startedAt, next), bytes);
        return { status: 200, json: { part: next } };
      }
      if (!Number.isInteger(part) || part < 0 || !existsSync(videoFile(body.startedAt, part))) return { status: 404, json: { error: 'no such video' } };
      appendFileSync(videoFile(body.startedAt, part), bytes);
      return { status: 200, json: { part } };
    }],
    // stopped: an alarm was ringing with its camera recorded, and now records no more.
    ['POST /api/recordings/delete-all', async (req, body) => {
      if (body?.confirm !== true) return { status: 400, json: { error: 'confirm must be true' } };
      const session = alarm.current();
      if (session) deletedDuring = session.startedAt;
      const stopped = session?.phase === 'ringing' && loadSettings().recordCamera;
      rmSync(folder(), { recursive: true, force: true });
      log.info('recordings', 'deleted all', { stopped });
      return { status: 200, json: { stopped } };
    }],
  ];
}
