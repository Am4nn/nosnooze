// Draws the launcher icon (a clock face with bells on a dark tile) at the Windows icon sizes and packs them into nosnooze.ico and public/icon.png.
// No dependencies: PNGs are rasterised and deflated here. Run: node windows/make-icon.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const SIZES = [16, 24, 32, 48, 64, 256];
const SUPERSAMPLE = 4;
const TILE = [26, 22, 20];
const FACE = [233, 137, 94];

// Shapes in a 100x100 box; first match wins, so details come before the tile.
function colorAt(x, y) {
  const dist = (cx, cy) => Math.hypot(x - cx, y - cy);
  if (Math.abs(x - 50) < 3 && y > 34 && y < 52) return TILE;
  if (Math.abs(y - 52) < 3 && x > 50 && x < 64) return TILE;
  if (dist(50, 54) < 28 || dist(26, 28) < 11 || dist(74, 28) < 11) return FACE;
  const inTile = Math.abs(x - 50) < 42 && Math.abs(y - 50) < 42;
  const nearCorner = Math.hypot(Math.max(0, Math.abs(x - 50) - 22), Math.max(0, Math.abs(y - 50) - 22)) > 20;
  return inTile && !nearCorner ? TILE : null;
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const c = colorAt(((px + (sx + 0.5) / SUPERSAMPLE) / size) * 100, ((py + (sy + 0.5) / SUPERSAMPLE) / size) * 100);
          if (c) { sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; sum[3] += 1; }
        }
      }
      const at = py * (size * 4 + 1) + 1 + px * 4;
      const n = Math.max(sum[3], 1);
      raw.set([sum[0] / n, sum[1] / n, sum[2] / n, (255 * sum[3]) / SUPERSAMPLE ** 2].map(Math.round), at);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const images = SIZES.map(png);
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
let offset = 6 + 16 * images.length;
const entries = images.map((image, i) => {
  const entry = Buffer.alloc(16);
  const dimension = SIZES[i] >= 256 ? 0 : SIZES[i];
  entry.set([dimension, dimension], 0);
  entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6); entry.writeUInt32LE(image.length, 8); entry.writeUInt32LE(offset, 12);
  offset += image.length;
  return entry;
});
const here = dirname(fileURLToPath(import.meta.url));
// The page reuses the largest size as its favicon so the app window shows the same icon.
writeFileSync(join(here, '..', 'public', 'icon.png'), images.at(-1));
writeFileSync(join(here, 'nosnooze.ico'), Buffer.concat([head, ...entries, ...images]));
