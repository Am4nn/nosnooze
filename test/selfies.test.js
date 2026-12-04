import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const dataDir = mkdtempSync(join(tmpdir(), 'nosnooze-selfies-'));
process.env.DATA_DIR = dataDir;
const { createServer } = await import('../server/http.js');
const { createRoutes } = await import('../server/main.js');
const { logsWritten } = await import('../server/log.js');
const store = await import('../server/store.js');
const { defaultSettings } = await import('../server/schedule.js');

const selfiesDir = join(dataDir, 'selfies');
const MARK = { nose: { x: 0.5, y: 0.15 }, leftShoulder: { x: 0.55, y: 0.25 }, rightShoulder: { x: 0.45, y: 0.25 } };
// A JPEG's start and end markers around some bytes.
const jpegOf = (size) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size, 7), Buffer.from([0xff, 0xd9])]);
const PHOTO = jpegOf(64);
// A morning that rang at 06:30 local time and passed just now.
const RING = new Date(2026, 11, 3, 6, 30);
const passedMorning = (over = {}) => ({ kind: 'morning', phase: 'passed', startedAt: RING.toISOString(), passedAt: new Date().toISOString(), recheckDueAt: new Date(Date.now() + 30 * 60_000).toISOString(), ...over });

let session;
let server;
let origin;

before(async () => {
  const routes = createRoutes({ current: () => session }, {}, {}, undefined, { system: {}, collectChecks: async () => [] });
  server = createServer({ routes });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const selfieSwitch = (on) => store.write('settings', { ...defaultSettings(), extras: { ...defaultSettings().extras, selfie: on } });

beforeEach(() => {
  rmSync(selfiesDir, { recursive: true, force: true });
  selfieSwitch(true);
  session = passedMorning();
});

const send = (method, path, body, headers = {}) =>
  fetch(`${origin}${path}`, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const post = (body, headers) => send('POST', '/api/selfies', body, headers);
const list = async () => (await fetch(`${origin}/api/selfies`)).json();
const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map((name) => relative(dataDir, join(dir, name))).sort() : []);

test('a selfie is kept as the morning\'s date, read back by a fixed name, and never cached', async () => {
  const res = await post({ jpeg: PHOTO.toString('base64') });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { date: '2026-12-03' });
  assert.deepEqual(readFileSync(join(selfiesDir, '2026-12-03.jpg')), PHOTO);
  const { photos, reference, mark } = await list();
  assert.deepEqual(photos.map((p) => p.date), ['2026-12-03']);
  assert.ok(Math.abs(Date.parse(photos[0].at) - Date.now()) < 60_000);
  assert.equal(reference, null);
  assert.equal(mark, null);
  const image = await fetch(`${origin}/api/selfies/2026-12-03.jpg`);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/jpeg');
  assert.equal(image.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), PHOTO);
});

test('a selfie of a morning that warmed up before midnight is dated by its ring', async () => {
  const ring = new Date(2026, 11, 3, 0, 2);
  session = passedMorning({ startedAt: new Date(ring - 4 * 60_000).toISOString(), ringsAt: ring.toISOString() });
  const res = await post({ jpeg: PHOTO.toString('base64') });
  assert.deepEqual(await res.json(), { date: '2026-12-03' });
});

test('the first selfie also sets the reference and its mark, dated as that morning\'s photo', async () => {
  assert.equal((await post({ jpeg: PHOTO.toString('base64'), reference: true, mark: MARK })).status, 200);
  const { photos, reference, mark } = await list();
  assert.deepEqual(photos.map((p) => p.date), ['2026-12-03']);
  assert.equal(reference, '2026-12-03');
  assert.deepEqual(mark, MARK);
  assert.deepEqual(JSON.parse(readFileSync(join(selfiesDir, 'mark.json'), 'utf8')), { date: '2026-12-03', ...MARK });
  const copy = await fetch(`${origin}/api/selfies/reference.jpg`);
  assert.equal(copy.status, 200);
  assert.equal(copy.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await copy.arrayBuffer()), PHOTO);
  assert.deepEqual(filesUnder(selfiesDir), ['2026-12-03.jpg', 'mark.json', 'reference.jpg'].map((name) => join('selfies', name)));
});

test('a selfie is refused with 409 outside the Done screen of a real morning, and nothing is kept', async () => {
  const refused = [
    null,
    passedMorning({ phase: 'ringing', passedAt: undefined, recheckDueAt: undefined }),
    passedMorning({ phase: 'stopped' }),
    passedMorning({ phase: 'gaveUp' }),
    passedMorning({ kind: 'rehearsal' }),
    passedMorning({ kind: 'recheck', recheckDueAt: undefined }),
    passedMorning({ kind: 'recheck', rehearsal: true, recheckDueAt: undefined }),
    // Long after the pass, the Done screen has given up on the selfie.
    passedMorning({ passedAt: new Date(Date.now() - 5 * 60_000).toISOString() }),
  ];
  for (const refusedSession of refused) {
    session = refusedSession;
    const res = await post({ jpeg: PHOTO.toString('base64') });
    assert.equal(res.status, 409, JSON.stringify(refusedSession));
  }
  assert.equal(existsSync(selfiesDir), false);
});

test('an early check-in that passed is a real morning too', async () => {
  session = passedMorning({ kind: 'early', alarmAt: new Date(2026, 11, 3, 7, 0).toISOString() });
  assert.equal((await post({ jpeg: PHOTO.toString('base64') })).status, 200);
});

test('with the switch off a selfie is refused with 403', async () => {
  selfieSwitch(false);
  assert.equal((await post({ jpeg: PHOTO.toString('base64') })).status, 403);
  assert.equal(existsSync(selfiesDir), false);
});

test('a selfie must be one JPEG, and a mark comes only with the reference', async () => {
  const jpeg = PHOTO.toString('base64');
  const bad = [
    undefined,
    {},
    { jpeg: '' },
    { jpeg: 'not base64!' },
    { jpeg: Buffer.from('a PNG, say').toString('base64') },
    { jpeg, reference: true },
    { jpeg, reference: false },
    { jpeg, mark: MARK },
    { jpeg, reference: true, mark: { ...MARK, nose: null } },
    { jpeg, date: '2026-01-01' },
  ];
  for (const body of bad) assert.equal((await post(body)).status, 400, JSON.stringify(body)?.slice(0, 80));
  assert.equal(existsSync(selfiesDir), false);
});

test('a selfie over 3 MB gives 413, while one over the usual 1 MB is taken', async () => {
  assert.equal((await post({ jpeg: jpegOf(2_000_000).toString('base64') })).status, 200);
  rmSync(selfiesDir, { recursive: true });
  assert.equal((await post({ jpeg: jpegOf(2_300_000).toString('base64') })).status, 413);
  assert.equal(existsSync(selfiesDir), false);
});

test('only the fixed names are served: a bad date or name gives 404', async () => {
  await post({ jpeg: PHOTO.toString('base64'), reference: true, mark: MARK });
  writeFileSync(join(dataDir, 'secret.jpg'), PHOTO);
  for (const path of ['2026-12-3.jpg', '2026-12-03.JPG', '2026-12-03.png', '2026-12-03.jpg.tmp', 'mark.json', '..%2Fsecret.jpg', '..%5Csecret.jpg', '%2E%2E%2Fsecret.jpg', 'reference.jpg%00', '2026-12-04.jpg']) {
    assert.equal((await fetch(`${origin}/api/selfies/${path}`)).status, 404, path);
  }
  assert.equal((await fetch(`${origin}/api/selfies/2026-12-03.jpg/x`)).status, 404);
});

test('the list holds only the dated photos, sorted by date', async () => {
  mkdirSync(selfiesDir, { recursive: true });
  for (const name of ['2026-12-05.jpg', '2026-11-30.jpg', 'reference.jpg', '2026-12-01.jpg', 'notes.txt', '2026-12-02.jpg.tmp']) writeFileSync(join(selfiesDir, name), PHOTO);
  const { photos, reference } = await list();
  assert.deepEqual(photos.map((p) => p.date), ['2026-11-30', '2026-12-01', '2026-12-05']);
  assert.equal(reference, null);
});

test('one photo can be deleted by its date; a bad or missing date gives 404', async () => {
  mkdirSync(selfiesDir, { recursive: true });
  for (const name of ['2026-12-01.jpg', '2026-12-02.jpg', 'reference.jpg']) writeFileSync(join(selfiesDir, name), PHOTO);
  assert.equal((await send('DELETE', '/api/selfies/2026-12-02')).status, 200);
  assert.deepEqual((await list()).photos.map((p) => p.date), ['2026-12-01']);
  for (const path of ['2026-12-02', '2026-12-1', 'reference', 'reference.jpg', '2026-12-01.jpg', '..%2Fsettings']) {
    assert.equal((await send('DELETE', `/api/selfies/${path}`)).status, 404, path);
  }
  assert.ok(existsSync(join(selfiesDir, 'reference.jpg')));
  assert.ok(existsSync(join(dataDir, 'settings.json')));
});

const addPhoto = (date) => writeFileSync(join(selfiesDir, `${date}.jpg`), PHOTO);
const REFERENCE_FILES = ['mark.json', 'reference.jpg'].map((name) => join('selfies', name));

test('deleting the photo the reference was taken from deletes the reference and its mark too', async () => {
  await post({ jpeg: PHOTO.toString('base64'), reference: true, mark: MARK });
  addPhoto('2026-12-04');
  assert.equal((await send('DELETE', '/api/selfies/2026-12-03')).status, 200);
  assert.deepEqual(filesUnder(selfiesDir), [join('selfies', '2026-12-04.jpg')]);
  const { photos, reference, mark } = await list();
  assert.deepEqual([photos.map((p) => p.date), reference, mark], [['2026-12-04'], null, null]);
});

test('deleting any other photo leaves the reference, even an older one', async () => {
  await post({ jpeg: PHOTO.toString('base64'), reference: true, mark: MARK });
  addPhoto('2026-12-01');
  addPhoto('2026-12-04');
  for (const date of ['2026-12-01', '2026-12-04']) assert.equal((await send('DELETE', `/api/selfies/${date}`)).status, 200);
  assert.deepEqual(filesUnder(selfiesDir), [join('selfies', '2026-12-03.jpg'), ...REFERENCE_FILES]);
  assert.equal((await list()).reference, '2026-12-03');
});

test('a mark saved without its date belongs to the oldest photo', async () => {
  mkdirSync(selfiesDir, { recursive: true });
  ['2026-12-01', '2026-12-02'].forEach(addPhoto);
  writeFileSync(join(selfiesDir, 'reference.jpg'), PHOTO);
  writeFileSync(join(selfiesDir, 'mark.json'), JSON.stringify(MARK));
  const { reference, mark } = await list();
  assert.deepEqual([reference, mark], ['2026-12-01', MARK]);
  assert.equal((await send('DELETE', '/api/selfies/2026-12-02')).status, 200);
  assert.deepEqual(filesUnder(selfiesDir), [join('selfies', '2026-12-01.jpg'), ...REFERENCE_FILES]);
  assert.equal((await send('DELETE', '/api/selfies/2026-12-01')).status, 200);
  assert.deepEqual(filesUnder(selfiesDir), []);
});

test('delete all needs confirm, then removes every photo, the reference and its mark', async () => {
  await post({ jpeg: PHOTO.toString('base64'), reference: true, mark: MARK });
  for (const body of [undefined, {}, { confirm: 'yes' }, { confirm: false }]) {
    assert.equal((await send('POST', '/api/selfies/delete-all', body)).status, 400, JSON.stringify(body));
  }
  assert.ok(existsSync(join(selfiesDir, 'reference.jpg')));
  assert.equal((await send('POST', '/api/selfies/delete-all', { confirm: true })).status, 200);
  assert.equal(existsSync(selfiesDir), false);
  assert.deepEqual(await list(), { photos: [], reference: null, mark: null });
  assert.equal((await send('POST', '/api/selfies/delete-all', { confirm: true })).status, 200);
});

test('saving, deleting and deleting all need the app\'s own origin and JSON', async () => {
  await post({ jpeg: PHOTO.toString('base64') });
  const foreign = { Origin: 'http://evil.test' };
  assert.equal((await post({ jpeg: PHOTO.toString('base64') }, foreign)).status, 403);
  assert.equal((await send('DELETE', '/api/selfies/2026-12-03', undefined, foreign)).status, 403);
  assert.equal((await send('POST', '/api/selfies/delete-all', { confirm: true }, foreign)).status, 403);
  assert.equal((await send('POST', '/api/selfies/delete-all', { confirm: true }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.ok(existsSync(join(selfiesDir, '2026-12-03.jpg')));
});

test('the picture lands only in data/selfies, and the log names the date but never holds the picture', async () => {
  const before = filesUnder(dataDir).filter((f) => !f.startsWith('logs'));
  const jpeg = PHOTO.toString('base64');
  await post({ jpeg, reference: true, mark: MARK });
  const added = filesUnder(dataDir).filter((f) => !f.startsWith('logs') && !before.includes(f));
  assert.ok(added.length > 0);
  assert.ok(added.every((f) => f.startsWith(`selfies`)), added.join());
  await logsWritten();
  const logs = filesUnder(join(dataDir, 'logs')).map((f) => readFileSync(join(dataDir, f), 'utf8')).join('');
  assert.match(logs, /"event":"saved".*"date":"2026-12-03"/);
  assert.ok(!logs.includes(jpeg));
  assert.ok(!logs.includes('/9j/'));
});
