// Usage: node tools/eval-vision.js <dir> [model ...]
// <dir> holds labelled JPEGs in made/ and unmade/ subfolders.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { askYesNo, BED_QUESTION } from '../server/vision.js';

const CANDIDATES = ['moondream', 'qwen2.5vl:3b', 'gemma3:4b'];
const [dir, ...models] = process.argv.slice(2);
if (!dir) {
  console.error('usage: node tools/eval-vision.js <dir> [model ...]');
  process.exit(1);
}

const photos = [['made', true], ['unmade', false]].flatMap(([folder, label]) =>
  (existsSync(join(dir, folder)) ? readdirSync(join(dir, folder)) : [])
    .filter((name) => /\.jpe?g$/i.test(name))
    .map((name) => ({ file: join(dir, folder, name), label })));
if (!photos.length) {
  console.error(`no JPEGs found in ${dir}/made or ${dir}/unmade`);
  process.exit(1);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

for (const model of models.length ? models : CANDIDATES) {
  let correct = 0;
  const latencies = [];
  for (const { file, label } of photos) {
    const start = performance.now();
    try {
      const answer = await askYesNo({ model, imageBase64: readFileSync(file).toString('base64'), question: BED_QUESTION });
      if (answer === label) correct += 1;
    } catch (error) {
      console.error(`${model} ${file}: ${error.message}`);
    }
    latencies.push(performance.now() - start);
  }
  console.log(`${model}: ${correct}/${photos.length} correct, median ${(median(latencies) / 1000).toFixed(1)} s`);
}
