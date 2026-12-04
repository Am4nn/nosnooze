import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from './log.js';

const PUBLIC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_BODY_BYTES = 1_000_000;
const CSP = "default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:";
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.task': 'application/octet-stream',
};

function send(res, status, json) {
  const body = JSON.stringify(json);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function sendFile(res, file, headers) {
  try {
    const info = await stat(file);
    if (!info.isFile()) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': info.size, ...headers });
    await pipeline(createReadStream(file), res);
  } catch {
    // Headers already sent means the body is cut short; dropping the connection is all that is left.
    if (res.headersSent) res.destroy();
    else send(res, 404, { error: 'not found' });
  }
}

function publicFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = resolve(join(PUBLIC_DIR, decoded));
  return file.startsWith(PUBLIC_DIR + sep) ? file : null;
}

// A page on another origin must not be able to drive the API, and through DNS rebinding not even read it.
function refusal(req, mutating) {
  const allowedHosts = [`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`];
  if (!allowedHosts.includes(req.headers.host)) return { status: 403, json: { error: 'bad host' } };
  if (!mutating) return null;
  if (req.headers.origin !== `http://${req.headers.host}`) return { status: 403, json: { error: 'bad origin' } };
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return { status: 415, json: { error: 'JSON only' } };
  return null;
}

class BodyTooLarge extends Error {}

// A body declared too large is refused before it is read; the server drops the rest of it once the answer is sent.
async function readJsonBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) throw new BodyTooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new BodyTooLarge();
    chunks.push(chunk);
  }
  return size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
}

// A route registered with one ":id" segment takes any value in that place, which it gets as its third argument. A route
// that takes bigger bodies than most says so in its own maxBodyBytes.
function findRoute(routes, method, pathname) {
  const exact = `${method} ${pathname}`;
  if (routes.has(exact)) return { key: exact, route: routes.get(exact) };
  const segments = pathname.split('/');
  for (let i = 1; i < segments.length; i++) {
    const key = `${method} ${[...segments.slice(0, i), ':id', ...segments.slice(i + 1)].join('/')}`;
    if (segments[i] && routes.has(key)) return { key, route: routes.get(key), id: segments[i] };
  }
  return {};
}

export function createServer({ routes }) {
  return http.createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', CSP);
    const startedAt = performance.now();
    let name = req.method;
    let error;
    // Named by the route, never the address, which can carry a song's name. A page over its log limit is the one refusal
    // left out, or its flood would reach the log after all.
    res.once('finish', () => {
      if (res.statusCode < 400 || res.statusCode === 429) return;
      const fields = { route: name, status: res.statusCode, ms: Math.round(performance.now() - startedAt), error };
      if (res.statusCode >= 500) log.error('api', 'request', fields);
      else log.warn('api', 'request', fields);
    });
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      name = `${req.method} ${pathname}`;
      const mutating = req.method !== 'GET' && req.method !== 'HEAD';
      const refused = refusal(req, mutating);
      if (refused) return send(res, refused.status, refused.json);
      const { key, route, id } = findRoute(routes, req.method, pathname);
      if (!route) {
        const file = req.method === 'GET' && publicFile(pathname);
        return file ? await sendFile(res, file) : send(res, 404, { error: 'not found' });
      }
      name = key;
      let body;
      try {
        body = mutating ? await readJsonBody(req, route.maxBodyBytes ?? MAX_BODY_BYTES) : undefined;
      } catch (thrown) {
        return thrown instanceof BodyTooLarge ? send(res, 413, { error: 'body too large' }) : send(res, 400, { error: 'invalid JSON body' });
      }
      const result = await route(req, body, id);
      error = result.json?.error;
      return result.file ? await sendFile(res, result.file, result.headers) : send(res, result.status, result.json);
    } catch (thrown) {
      error = thrown;
      return send(res, 500, { error: 'server error' });
    }
  });
}
