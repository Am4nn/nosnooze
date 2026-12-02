// Usage: node tools/bench-vision.js [dir] [rounds]
// Times the vision model the way the app runs it (its own Ollama, context 2048): from `ollama serve` to the first answer,
// a warm yes/no bed question, door grounding, and the memory it holds while loaded. <dir> (default shots) holds
// PNGs, best at most 960 wide like the frames the app sends. Each round starts Ollama cold and stops it after.
import { readdirSync, readFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join } from 'node:path';
import { createOllama, OLLAMA_URL } from '../server/ollama.js';
import { defaultSettings } from '../server/schedule.js';
import { askYesNo, BED_QUESTION, findDoors } from '../server/vision.js';

// Loading the model with less free than this would push other work on the laptop into swap.
const MIN_FREE_BYTES = 4 * 1024 ** 3;
const GB = 1024 ** 3;
const [dir = 'shots', rounds = '3'] = process.argv.slice(2);
const model = defaultSettings().visionModel;

// A PNG states its size in the header right after the signature.
const images = readdirSync(dir)
  .filter((name) => /\.png$/i.test(name))
  .map((name) => {
    const data = readFileSync(join(dir, name));
    return { name, imageBase64: data.toString('base64'), width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  });
if (!images.length) {
  console.error(`no PNGs in ${dir}`);
  process.exit(1);
}

const answering = () => fetch(`${OLLAMA_URL}/api/version`).then((r) => r.ok, () => false);
if (await answering()) {
  console.error('Ollama is already running, so a cold start cannot be measured; stop it first.');
  process.exit(1);
}

const samples = { cold: [], serve: [], yesNo: [], doors: [], ram: [], vram: [] };
const failures = [];

async function timed(list, label, work) {
  const startedAt = performance.now();
  try {
    const result = await work();
    list.push(performance.now() - startedAt);
    return result;
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
    return null;
  }
}

for (let round = 1; round <= Number(rounds); round++) {
  if (freemem() < MIN_FREE_BYTES) {
    console.error(`round ${round} skipped: ${(freemem() / GB).toFixed(1)} GB free, needs ${MIN_FREE_BYTES / GB} GB`);
    break;
  }
  const ollama = createOllama();
  const [first, ...rest] = images;
  try {
    const startedAt = performance.now();
    await timed(samples.serve, 'serve', () => ollama.ensureOllama());
    await askYesNo({ model, imageBase64: first.imageBase64, question: BED_QUESTION, timeoutMs: 10 * 60_000 }).catch((error) => failures.push(`cold: ${error.message}`));
    samples.cold.push(performance.now() - startedAt);
    const loaded = (await (await fetch(`${OLLAMA_URL}/api/ps`)).json()).models.find((m) => m.name === model);
    if (loaded) {
      samples.ram.push(loaded.size);
      samples.vram.push(loaded.size_vram);
    }
    for (const image of [...rest, first]) {
      await timed(samples.yesNo, `yes/no ${image.name}`, () => askYesNo({ model, imageBase64: image.imageBase64, question: BED_QUESTION }));
      const doors = await timed(samples.doors, `doors ${image.name}`, () => findDoors({ model, ...image }));
      if (doors) console.log(`round ${round} ${image.name} (${image.width}x${image.height}): ${doors.length} door(s)`);
    }
  } finally {
    await ollama.release();
  }
}

const stats = (values, unit, scale) => {
  if (!values.length) return '| none | | |';
  const sorted = [...values].sort((a, b) => a - b);
  const show = (v) => `${(v / scale).toFixed(1)} ${unit}`;
  return `| ${sorted.length} | ${show(sorted[Math.floor(sorted.length / 2)])} | ${show(sorted[0])} | ${show(sorted.at(-1))} |`;
};

console.log(`\n${model}, num_ctx 2048, ${images.length} image(s) from ${dir}\n`);
console.log('| Measure | Runs | Median | Min | Max |');
console.log('|---|---|---|---|---|');
console.log(`| Cold: ollama serve start to first answer ${stats(samples.cold, 's', 1000)}`);
console.log(`| of which ollama serve start to answering ${stats(samples.serve, 's', 1000)}`);
console.log(`| Warm yes/no bed question ${stats(samples.yesNo, 's', 1000)}`);
console.log(`| Door grounding ${stats(samples.doors, 's', 1000)}`);
console.log(`| Loaded size (RAM + VRAM) ${stats(samples.ram, 'GB', GB)}`);
console.log(`| of which in VRAM ${stats(samples.vram, 'GB', GB)}`);
if (failures.length) console.log(`\nFailures:\n${failures.join('\n')}`);
