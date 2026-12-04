import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createOllama, needsOllama, NUM_CTX, NUM_THREAD, OllamaUnavailable } from '../server/ollama.js';

const EXE = String.raw`C:\Users\me\AppData\Local\Programs\Ollama\ollama.exe`;

// A stand-in for Ollama: unreachable until started (or from the outset when foreign), recording every request.
function setup({ foreign = false, installed = true, bootMs = 20, neverAnswers = false, loadFails = false } = {}) {
  const state = { up: foreign, requests: [], started: [], killed: [] };
  const fetch = async (url, init = {}) => {
    if (!state.up) throw new TypeError('fetch failed');
    const path = new URL(url).pathname;
    if (path !== '/api/version') state.requests.push({ path, body: JSON.parse(init.body) });
    const ok = !(loadFails && path === '/api/generate');
    return { ok, status: ok ? 200 : 500, json: async () => ({}) };
  };
  const start = (exe) => {
    state.started.push(exe);
    const child = new EventEmitter();
    state.child = child;
    child.pid = 4242;
    if (!neverAnswers) setTimeout(() => (state.up = true), bootMs);
    return child;
  };
  const kill = async (child) => {
    state.killed.push(child.pid);
    state.up = false;
  };
  const ollama = createOllama({ exe: EXE, exists: (path) => installed && path === EXE, start, kill, fetch, pingMs: 5, startTimeoutMs: 300 });
  return { state, ollama };
}

test('an Ollama that already answers is used as it is and never stopped', async () => {
  const { state, ollama } = setup({ foreign: true });
  await ollama.ensureOllama();
  await ollama.release();
  assert.deepEqual(state.started, []);
  assert.deepEqual(state.killed, []);
});

test('when nothing answers, the installed Ollama is started once and awaited, however many ask', async () => {
  const { state, ollama } = setup();
  await Promise.all([ollama.ensureOllama(), ollama.ensureOllama()]);
  assert.deepEqual(state.started, [EXE]);
  assert.equal(state.up, true);
  await ollama.ensureOllama();
  assert.equal(state.started.length, 1);
});

test('a missing install is reported as Ollama being unavailable, and nothing is started', async () => {
  const { state, ollama } = setup({ installed: false });
  await assert.rejects(ollama.ensureOllama(), (error) => error instanceof OllamaUnavailable && /not installed/.test(error.message));
  assert.deepEqual(state.started, []);
});

test('a release while the first check is still out means nothing is started afterwards', async () => {
  let answerPing;
  const started = [];
  const fetch = (url) => (url.endsWith('/api/version') ? new Promise((resolve, reject) => (answerPing = () => reject(new TypeError('fetch failed')))) : Promise.reject(new TypeError('fetch failed')));
  const ollama = createOllama({ exe: EXE, exists: () => true, start: (exe) => started.push(exe), kill: async () => {}, fetch, pingMs: 5, startTimeoutMs: 300 });
  const starting = ollama.ensureOllama();
  await ollama.release();
  answerPing();
  await assert.rejects(starting, OllamaUnavailable);
  assert.deepEqual(started, []);
});

test('a child that exits before it answers is reported at once', async () => {
  const { state, ollama } = setup({ neverAnswers: true });
  const starting = ollama.ensureOllama();
  await new Promise((resolve) => setTimeout(resolve, 10));
  state.child.emit('exit', 1);
  await assert.rejects(starting, (error) => error instanceof OllamaUnavailable && /stopped/.test(error.message));
  assert.deepEqual(state.killed, []);
});

test('a task that needs Ollama runs only after Ollama answers, and not at all when it cannot start', async () => {
  const order = [];
  const ok = { ensureOllama: async () => order.push('ensure') };
  assert.equal(await needsOllama(ok, async (args) => order.push(`task ${args.n}`) && 'answer')({ n: 1 }), 'answer');
  assert.deepEqual(order, ['ensure', 'task 1']);
  const down = { ensureOllama: async () => { throw new OllamaUnavailable('Ollama is not installed'); } };
  await assert.rejects(needsOllama(down, async () => order.push('never'))({}), OllamaUnavailable);
  assert.equal(order.length, 2);
});

test('an Ollama that never answers is stopped and reported, and a later call tries again', async () => {
  const { state, ollama } = setup({ neverAnswers: true });
  await assert.rejects(ollama.ensureOllama(), /did not start/);
  assert.deepEqual(state.killed, [4242]);
  await assert.rejects(ollama.ensureOllama());
  assert.equal(state.started.length, 2);
});

test('an Ollama that exits while starting is reported at once', async () => {
  const { ollama } = setup({ neverAnswers: true });
  const started = ollama.ensureOllama();
  await new Promise((resolve) => setTimeout(resolve, 10));
  ollama.release();
  await assert.rejects(started, /stopped/);
});

test('warming loads the model once per session with the small context and the session keep-alive', async () => {
  const { state, ollama } = setup();
  const [ms] = await Promise.all([ollama.warm('qwen2.5vl:3b'), ollama.warm('qwen2.5vl:3b')]);
  await ollama.warm('qwen2.5vl:3b');
  assert.equal(typeof ms, 'number');
  assert.deepEqual(state.requests, [{ path: '/api/generate', body: { stream: false, keep_alive: '2h', model: 'qwen2.5vl:3b', options: { num_ctx: NUM_CTX, num_thread: NUM_THREAD } } }]);
  assert.equal(NUM_CTX, 2048);
});

test('release unloads the warmed model, then stops the Ollama it started', async () => {
  const { state, ollama } = setup();
  await ollama.warm('qwen2.5vl:3b');
  await ollama.release();
  assert.deepEqual(state.requests.at(-1).body, { stream: false, keep_alive: 0, model: 'qwen2.5vl:3b', options: { num_ctx: NUM_CTX, num_thread: NUM_THREAD } });
  assert.deepEqual(state.killed, [4242]);
  await ollama.release();
  assert.equal(state.requests.length, 2);
  assert.equal(state.killed.length, 1);
});

test('release on a foreign Ollama unloads the model it warmed and stops nothing', async () => {
  const { state, ollama } = setup({ foreign: true });
  await ollama.warm('qwen2.5vl:3b');
  await ollama.release();
  assert.equal(state.requests.at(-1).body.keep_alive, 0);
  assert.deepEqual(state.killed, []);
});

test('a failed warm-up is tried again by the next call', async () => {
  const { state, ollama } = setup({ loadFails: true });
  await assert.rejects(ollama.warm('qwen2.5vl:3b'), /500/);
  await assert.rejects(ollama.warm('qwen2.5vl:3b'), /500/);
  assert.equal(state.requests.length, 2);
});
