import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameTimes, webm } from '../public/js/logic/video.js';

const MASTERS = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675, 0xa0]);

// Reads a Matroska file back into { id, value } elements: masters hold their children, the rest their bytes.
function read(bytes, from = 0, to = bytes.length) {
  const out = [];
  let at = from;
  const vint = (keepMarker) => {
    let length = 1;
    while (!(bytes[at] & (0x100 >> length))) length++;
    let value = keepMarker ? bytes[at] : bytes[at] & (0xff >> length);
    for (let i = 1; i < length; i++) value = value * 256 + bytes[at + i];
    at += length;
    return value;
  };
  while (at < to) {
    const id = vint(true);
    const size = vint(false);
    out.push({ id, value: MASTERS.has(id) ? read(bytes, at, at + size) : bytes.subarray(at, at + size) });
    at += size;
  }
  return out;
}

const find = (elements, id) => elements.find((e) => e.id === id).value;
const all = (elements, id) => elements.filter((e) => e.id === id).map((e) => e.value);
const number = (value) => value.reduce((n, byte) => n * 256 + byte, 0);
const words = (value) => new TextDecoder().decode(value);

test('frames start on the speed\'s beat, rounded to the millisecond from the start, so their times never drift', () => {
  assert.deepEqual(frameTimes(3, 4), [0, 250, 500, 750]);
  assert.deepEqual(frameTimes(4, 8), [0, 125, 250, 375, 500]);
  assert.deepEqual(frameTimes(6, 12), [0, 83, 167, 250, 333, 417, 500]);
  const year = frameTimes(365, 12);
  assert.equal(year.length, 366);
  assert.equal(year.at(-1), Math.round((365 * 1000) / 12));
  for (let i = 0; i < 365; i++) assert.ok([83, 84].includes(year[i + 1] - year[i]), `frame ${i}`);
});

test('the video holds every frame once, in order, each for its own time and the last until the end', () => {
  const times = frameTimes(3, 8);
  const photos = [[1, 2, 3], [4, 5], [6]].map((data, i) => ({ data: Uint8Array.from(data), start: times[i] }));
  const [header, segment] = read(webm({ width: 1280, height: 960, frames: photos, end: times.at(-1) }));
  assert.equal(words(find(header.value, 0x4282)), 'webm');
  const info = find(segment.value, 0x1549a966);
  assert.equal(number(find(info, 0x2ad7b1)), 1_000_000);
  assert.equal(new DataView(find(info, 0x4489).buffer, find(info, 0x4489).byteOffset).getFloat64(0), 375);
  const track = find(find(segment.value, 0x1654ae6b), 0xae);
  assert.equal(words(find(track, 0x86)), 'V_VP8');
  const video = find(track, 0xe0);
  assert.deepEqual([number(find(video, 0xb0)), number(find(video, 0xba))], [1280, 960]);

  const clusters = all(segment.value, 0x1f43b675);
  assert.equal(clusters.length, 3);
  clusters.forEach((cluster, i) => {
    assert.equal(number(find(cluster, 0xe7)), times[i]);
    const group = find(cluster, 0xa0);
    assert.equal(number(find(group, 0x9b)), times[i + 1] - times[i]);
    const block = find(group, 0xa1);
    assert.deepEqual([...block.subarray(0, 4)], [0x81, 0, 0, 0]);
    assert.deepEqual(block.subarray(4), photos[i].data);
  });
});
