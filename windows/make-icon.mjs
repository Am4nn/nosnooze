// Rasterises windows/icon/*.svg with headless Chrome into nosnooze.ico and public/icon.png.
// The 16 px size uses its own hand-snapped drawing so it stays crisp. Run: node windows/make-icon.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const here = dirname(fileURLToPath(import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'nosnooze-icon-'));

function render(size) {
  const svg = join(here, 'icon', size === 16 ? 'no-z-16.svg' : 'no-z.svg');
  const out = join(scratch, `${size}.png`);
  // Chrome enforces a minimum window size, so the SVG is pinned to the top-left corner at its exact size.
  const page = join(scratch, `${size}.html`);
  writeFileSync(page, `<body style="margin:0"><img src="${pathToFileURL(svg).href}" width="${size}" height="${size}">`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000',
    `--user-data-dir=${join(scratch, 'profile')}`, `--window-size=${size},${size}`, `--screenshot=${out}`, pathToFileURL(page).href], { stdio: 'ignore' });
  return readFileSync(out);
}

try {
  const images = SIZES.map(render);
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
  // The page reuses the largest size as its favicon so the app window shows the same icon.
  writeFileSync(join(here, '..', 'public', 'icon.png'), images.at(-1));
  writeFileSync(join(here, 'nosnooze.ico'), Buffer.concat([head, ...entries, ...images]));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
