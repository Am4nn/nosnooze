// A timelapse saved as a video: when each photo starts, and the WebM file around the encoded frames. The file counts in
// whole milliseconds; every time is rounded from the start, so the rounding never adds up along the video.

// Where each of `count` frames starts at `fps`, then where the last one ends.
export const frameTimes = (count, fps) => Array.from({ length: count + 1 }, (_, i) => Math.round((i * 1000) / fps));

const TRACK = 1;
const ID = {
  ebml: 0x1a45dfa3, ebmlVersion: 0x4286, ebmlReadVersion: 0x42f7, maxIdLength: 0x42f2, maxSizeLength: 0x42f3, docType: 0x4282, docTypeVersion: 0x4287, docTypeReadVersion: 0x4285,
  segment: 0x18538067, info: 0x1549a966, timestampScale: 0x2ad7b1, muxingApp: 0x4d80, writingApp: 0x5741, duration: 0x4489,
  tracks: 0x1654ae6b, trackEntry: 0xae, trackNumber: 0xd7, trackUid: 0x73c5, trackType: 0x83, codecId: 0x86, video: 0xe0, pixelWidth: 0xb0, pixelHeight: 0xba,
  cluster: 0x1f43b675, timestamp: 0xe7, blockGroup: 0xa0, block: 0xa1, blockDuration: 0x9b,
};

function concat(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const byteLength = (value) => {
  let length = 1;
  while (value >= 256 ** length) length++;
  return length;
};

function bigEndian(value, length) {
  const out = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i--, value = Math.floor(value / 256)) out[i] = value % 256;
  return out;
}

// Every size is written in eight bytes, so an element's size never depends on what is written after it.
const element = (id, ...children) => {
  const body = concat(children);
  return concat([bigEndian(id, byteLength(id)), Uint8Array.of(1), bigEndian(body.length, 7), body]);
};
const uint = (id, value) => element(id, bigEndian(value, byteLength(value)));
const text = (id, value) => element(id, new TextEncoder().encode(value));
function float(id, value) {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return element(id, out);
}

// `frames` are VP8 key frames, each with its start in ms; each lasts until the next one starts, the last until `end`.
// Each frame is a cluster of its own and states its duration, so a player holds every photo for exactly its time, the
// last one too.
export function webm({ width, height, frames, end }) {
  const header = element(ID.ebml, uint(ID.ebmlVersion, 1), uint(ID.ebmlReadVersion, 1), uint(ID.maxIdLength, 4), uint(ID.maxSizeLength, 8), text(ID.docType, 'webm'), uint(ID.docTypeVersion, 2), uint(ID.docTypeReadVersion, 2));
  const info = element(ID.info, uint(ID.timestampScale, 1_000_000), text(ID.muxingApp, 'NoSnooze'), text(ID.writingApp, 'NoSnooze'), float(ID.duration, end));
  const track = element(ID.trackEntry, uint(ID.trackNumber, TRACK), uint(ID.trackUid, TRACK), uint(ID.trackType, 1), text(ID.codecId, 'V_VP8'), element(ID.video, uint(ID.pixelWidth, width), uint(ID.pixelHeight, height)));
  // A block: its track, its time from the cluster's (none), no flags, then the frame.
  const clusters = frames.map(({ data, start }, i) => element(ID.cluster, uint(ID.timestamp, start), element(ID.blockGroup, element(ID.block, Uint8Array.of(0x80 | TRACK, 0, 0, 0), data), uint(ID.blockDuration, (frames[i + 1]?.start ?? end) - start))));
  return concat([header, element(ID.segment, info, element(ID.tracks, track), ...clusters)]);
}
