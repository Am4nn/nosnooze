import { readFileSync } from 'node:fs';

const standing = JSON.parse(readFileSync(new URL('../fixtures/poses/standing.json', import.meta.url), 'utf8'));

export const SHOULDER_WIDTH = 0.1;
export const WIDE = 16 / 9;

// Standing fixture with a head, mouth and hands at the sides; overrides map landmark index to partial landmark.
export function body(overrides = {}) {
  const base = { 0: { x: 0.5, y: 0.15 }, 9: { x: 0.49, y: 0.18 }, 10: { x: 0.51, y: 0.18 }, 15: { x: 0.58, y: 0.5 }, 16: { x: 0.42, y: 0.5 } };
  const all = { ...base, ...overrides };
  return standing.map((p, i) => ({ ...p, ...all[i] }));
}

export const widen = (pose) => pose.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) / WIDE }));

export function seededRng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
