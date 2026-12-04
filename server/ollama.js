import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

// Ollama runs only while the app needs it: started here, and stopped again when the alarm or the app is done.
const HOST = '127.0.0.1:11434';
export const OLLAMA_URL = `http://${HOST}`;
const OLLAMA_EXE = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Ollama', 'ollama.exe');
// The model's default context made the 3B vision model take 8 GB; one picture and a short answer fit in this.
export const NUM_CTX = 2048;
// By default the model takes every physical core and the whole laptop slows while it answers. A quarter of the logical
// cores is half the physical ones with two threads per core, and a bed check took as long on 4 threads as on 8: about 16 s.
export const NUM_THREAD = Math.max(2, Math.floor(availableParallelism() / 4));
// Long enough for any morning; if the app dies before unloading, Ollama still frees the memory by itself.
const KEEP_ALIVE = '2h';
const START_TIMEOUT_MS = 30_000;
const PING_MS = 250;
const PING_TIMEOUT_MS = 2000;
// The first load after a reboot read the model from disk in almost five minutes while other work held the memory.
const LOAD_TIMEOUT_MS = 10 * 60_000;
const UNLOAD_TIMEOUT_MS = 10_000;

// Every request carries the same context, threads and keep-alive: another context or thread count makes Ollama load the
// model again, and its default keep-alive would unload it mid-morning.
export const requestBody = (body) => ({ stream: false, keep_alive: KEEP_ALIVE, ...body, options: { num_ctx: NUM_CTX, num_thread: NUM_THREAD, ...body.options } });

// Pinned to localhost, whatever OLLAMA_HOST says, so the model is never reachable from the network.
const defaultStart = (exe) => spawn(exe, ['serve'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, OLLAMA_HOST: HOST } });
// The model runs in a process of its own under the server, so the whole tree goes.
const defaultKill = (child) => new Promise((resolve) => execFile('taskkill', ['/F', '/T', '/PID', String(child.pid)], { windowsHide: true }, () => resolve()));

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Ollama itself is missing or would not start, as opposed to the model failing to answer.
export class OllamaUnavailable extends Error {}

export const needsOllama = (ollama, task) => async (args) => {
  await ollama.ensureOllama();
  return task(args);
};

export function createOllama({ exe = OLLAMA_EXE, exists = existsSync, start = defaultStart, kill = defaultKill, fetch = globalThis.fetch, pingMs = PING_MS, startTimeoutMs = START_TIMEOUT_MS } = {}) {
  // Only an Ollama this app started is ever stopped by it.
  let child = null;
  let starting = null;
  let warming = null;
  let warmedModel = null;
  // A release while a start is still deciding must keep that start from spawning anything afterwards.
  let releases = 0;

  const answers = () => fetch(`${OLLAMA_URL}/api/version`, { signal: AbortSignal.timeout(PING_TIMEOUT_MS) }).then((r) => r.ok, () => false);

  async function post(path, body, timeoutMs) {
    const response = await fetch(`${OLLAMA_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
    return response.json();
  }

  async function launch() {
    const round = releases;
    if (await answers()) return;
    if (round !== releases) throw new OllamaUnavailable('Ollama stopped while starting');
    if (!exists(exe)) throw new OllamaUnavailable('Ollama is not installed');
    const proc = start(exe);
    child = proc;
    const forget = () => {
      if (child === proc) child = null;
    };
    proc.once('error', forget);
    proc.once('exit', forget);
    const deadline = performance.now() + startTimeoutMs;
    while (!(await answers())) {
      if (child !== proc) throw new OllamaUnavailable('Ollama stopped while starting');
      if (performance.now() > deadline) {
        forget();
        await kill(proc);
        throw new OllamaUnavailable('Ollama did not start');
      }
      await wait(pingMs);
    }
  }

  function ensureOllama() {
    starting ??= launch().finally(() => (starting = null));
    return starting;
  }

  async function load(model) {
    const startedAt = performance.now();
    await ensureOllama();
    warmedModel = model;
    await post('/api/generate', requestBody({ model }), LOAD_TIMEOUT_MS);
    return Math.round(performance.now() - startedAt);
  }

  // Resolves to how long the model took to be ready, starting Ollama first when needed. A failed load is tried again next time.
  function warm(model) {
    if (!warming) {
      const attempt = load(model).catch((error) => {
        if (warming === attempt) warming = null;
        throw error;
      });
      warming = attempt;
    }
    return warming;
  }

  async function release() {
    const model = warmedModel;
    const proc = child;
    releases += 1;
    warming = null;
    warmedModel = null;
    child = null;
    if (model) await post('/api/generate', requestBody({ model, keep_alive: 0 }), UNLOAD_TIMEOUT_MS).catch(() => {});
    if (proc) await kill(proc);
  }

  return { ensureOllama, warm, release };
}
