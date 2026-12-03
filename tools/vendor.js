import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const path = (relative) => fileURLToPath(new URL(relative, root));
const vendorDir = path('public/vendor/');
const visionDir = path('node_modules/@mediapipe/tasks-vision/');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(vendorDir, { recursive: true });
cpSync(`${visionDir}wasm`, `${vendorDir}wasm`, { recursive: true });
cpSync(`${visionDir}vision_bundle.mjs`, `${vendorDir}vision_bundle.mjs`);

const { models, onnxruntime } = JSON.parse(readFileSync(path('vendor.lock.json'), 'utf8'));
for (const [name, { url, sha256: expected }] of Object.entries({ ...models, ...onnxruntime })) {
  const target = `${vendorDir}${name}`;
  if (existsSync(target) && sha256(readFileSync(target)) === expected) continue;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${name}: download failed with ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) throw new Error(`${name}: sha256 mismatch, expected ${expected} but got ${actual}`);
  writeFileSync(target, bytes);
}
