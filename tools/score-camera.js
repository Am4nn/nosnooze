// Replays camera recordings through the logic the alarm page runs and scores how steady its reading is, so a change to
// the tracking is judged on real mornings rather than on another live run. Name recordings, or folders of them:
//   node tools/score-camera.js data/recordings .tmp/recordings
// It reads the alarm's own recordings (*.jsonl.gz, see public/js/logic/recording.js) and the older numbers-only ones
// (*.json, from guided runs whose frames carry a `phase`). Each file gets one row:
// - flips/min: changes of the presence state a minute, overall and while the labels have them lying or standing;
// - s to up: each time they got up, from the first frame any pose stood to the reading's `up`;
// - false up/stand: times the reading went up, and went standing, while the labels have the room or the chair empty;
// - away s: each absence as the washroom step times it, and in brackets how long a labelled trip out really took, which
//   one of them should match.
// Labels are a recording's stages or a guided run's phases. Nothing here is random, so a file always scores the same.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { constants, gunzipSync } from 'node:zlib';
import { bodyCentre, classifyPerson } from '../public/js/logic/pose.js';
import { seePeople, startPresence } from '../public/js/logic/presence.js';
import { toObject, toOutline, toPose } from '../public/js/logic/recording.js';
import { bedZoneOrSeen, smoothBed } from '../public/js/logic/room.js';
import { trackAway } from '../public/js/logic/routine.js';

// What the labels have them doing: a guided run's phases, and an alarm's stages (asleep through the warm-up, getting up
// while it rings, up once it has seen them up).
const LYING = ['lying', 'lie2', 'countdown'];
const STANDING = ['back', 'up2', 'behind', 'clear', 'up', 'thought'];
const GETTING_UP = ['toDoor', 'back', 'up2', 'toBehind', 'ring', 'quick', 'escalated'];
const EMPTY = ['empty', 'emptyChair', 'out'];
const OUT = ['out'];
const MINUTE_MS = 60_000;

// Files with no frames, like the photo comparisons kept beside the runs, give none.
const legacyFrames = ({ w, h, frames = [] }) =>
  frames.every((frame) => frame.poses.every((pose) => pose.lm))
    ? frames.map(({ t, phase, poses, objects }) => ({ t, label: phase, size: [w, h], room: null, poses: poses.map((pose) => toPose(pose.lm)), bedPoses: [], objects }))
    : null;

// A frame the models had nothing new for keeps the last one's lists, as the page does, so the bed is not blended twice.
function recordedFrames(lines) {
  let room = null;
  let last = null;
  const frames = [];
  for (const line of lines) {
    if (line.room) room = { bed: toOutline(line.room.bed), moved: false };
    if (!line.stage) continue;
    const seen = line.again && last ? last : { poses: (line.people ?? []).map((person) => toPose(person.points)), bedPoses: (line.bedPeople ?? []).map(toPose), objects: (line.objects ?? []).map(toObject) };
    last = seen;
    frames.push({ t: line.t, label: line.stage, size: line.size, room, ...seen });
  }
  return frames;
}

// The frames to replay, or null for a file that has no keypoints to replay. A batch cut off as it was written still reads
// up to its unfinished line, and the lines go by their time, whatever order their batches came in.
export function readRecording(file) {
  if (file.endsWith('.json')) return legacyFrames(JSON.parse(readFileSync(file, 'utf8')));
  const text = gunzipSync(readFileSync(file), { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8');
  return recordedFrames(text.split('\n').slice(0, -1).map((line) => JSON.parse(line)).sort((a, b) => a.t - b.t));
}

// What the page would have read on each frame, with the washroom step's timing of absences.
export function replay(frames) {
  let tracker = startPresence(true);
  let liveBed = null;
  let away = { awaySinceMs: null, awayFlipMs: null, awayMs: null, seenAt: null, flipFrom: null, leftDesk: false, exitAt: null, backAt: null };
  return frames.map(({ t, label, size, room, poses, bedPoses, objects }) => {
    const aspect = size[0] / size[1];
    liveBed = smoothBed(liveBed, objects);
    const seen = seePeople(tracker, poses, { aspect, bed: bedZoneOrSeen(room, liveBed), objects, bedPoses, nowMs: t });
    tracker = seen.tracker;
    const before = away.awayMs;
    away = trackAway(away, seen.state, t, seen.person && bodyCentre(seen.person));
    return {
      t,
      label,
      state: seen.state,
      up: seen.up,
      rawStanding: poses.some((pose) => classifyPerson(pose, aspect)?.state === 'standing'),
      awayMs: before === null && away.awayMs !== null ? away.awayMs : null,
    };
  });
}

// Runs of frames under one label, as [first, last] indexes.
function segments(read, labels) {
  const runs = [];
  read.forEach((frame, i) => {
    if (!labels.includes(frame.label)) return;
    if (runs.length && runs.at(-1)[1] === i - 1 && read[i - 1].label === frame.label) runs.at(-1)[1] = i;
    else runs.push([i, i]);
  });
  return runs;
}

function flipsPerMinute(read, labels) {
  let flips = 0;
  let ms = 0;
  for (let i = 1; i < read.length; i++) {
    if (labels && !(labels.includes(read[i].label) && labels.includes(read[i - 1].label))) continue;
    ms += read[i].t - read[i - 1].t;
    if (read[i].state !== read[i - 1].state) flips += 1;
  }
  return ms ? (flips * MINUTE_MS) / ms : null;
}

// Until the next time they get up, so an `up` that comes after its label has ended still counts for it.
function secondsToUp(read) {
  const runs = segments(read, GETTING_UP);
  return runs.map(([first, last], k) => {
    const end = k + 1 < runs.length ? runs[k + 1][0] : read.length;
    const stood = read.slice(first, last + 1).findIndex((frame) => frame.rawStanding);
    if (stood < 0) return null;
    const up = read.slice(first + stood, end).find((frame) => frame.up);
    return up ? (up.t - read[first + stood].t) / 1000 : null;
  });
}

function emptyRoomRises(read) {
  const rises = { up: 0, standing: 0 };
  for (const [first, last] of segments(read, EMPTY)) {
    for (let i = Math.max(first, 1); i <= last; i++) {
      if (read[i].up && !read[i - 1].up) rises.up += 1;
      if (read[i].state === 'standing' && read[i - 1].state !== 'standing') rises.standing += 1;
    }
  }
  return rises;
}

// They walk out and back in standing, and a rumpled bed can show a pose while they are gone, so each trip out lasts from
// the frame after the last one any pose stood in before it to the first one any pose stood in after it.
function tripsOut(read) {
  return segments(read, OUT).map(([first, last]) => {
    let from = first;
    while (from > 0 && !read[from - 1].rawStanding) from -= 1;
    let to = last + 1;
    while (to < read.length && !read[to].rawStanding) to += 1;
    return to < read.length ? (read[to].t - read[from].t) / 1000 : null;
  });
}

export function score(read) {
  return {
    minutes: (read.at(-1).t - read[0].t) / MINUTE_MS,
    flips: { all: flipsPerMinute(read), lying: flipsPerMinute(read, LYING), standing: flipsPerMinute(read, STANDING) },
    toUp: secondsToUp(read),
    falseUps: emptyRoomRises(read),
    away: read.filter((frame) => frame.awayMs !== null).map((frame) => frame.awayMs / 1000),
    trips: tripsOut(read),
  };
}

const fixed = (value) => (value === null ? '–' : value.toFixed(1));
const COLUMNS = [
  ['file', 18],
  ['min', 5],
  ['flips/min', 10],
  ['lying', 7],
  ['standing', 9],
  ['s to up', 18],
  ['false up/stand', 15],
  ['away s', 0],
];

export function table(rows) {
  const line = (cells) => cells.map((cell, i) => (i === 0 ? cell.padEnd(COLUMNS[i][1]) : cell.padStart(COLUMNS[i][1]))).join(' ').trimEnd();
  const cells = ({ name, result: r }) => {
    if (!r) return [name, 'no keypoints to replay'];
    const away = r.away.map(fixed).join(' ') + (r.trips.length ? ` (${r.trips.map(fixed).join(' ')})` : '');
    return [name, fixed(r.minutes), fixed(r.flips.all), fixed(r.flips.lying), fixed(r.flips.standing), r.toUp.map(fixed).join(' ') || '–', `${r.falseUps.up}/${r.falseUps.standing}`, away || '–'];
  };
  return [line(COLUMNS.map(([title]) => title)), ...rows.map((row) => (row.result ? line(cells(row)) : cells(row).join('  ')))].join('\n');
}

const RECORDING = /\.(json|jsonl\.gz)$/;

if (import.meta.main) {
  const files = process.argv.slice(2).flatMap((path) => (statSync(path).isDirectory() ? readdirSync(path).sort().map((name) => join(path, name)) : [path])).filter((file) => RECORDING.test(file));
  const rows = files.flatMap((file) => {
    const frames = readRecording(file);
    return frames?.length === 0 ? [] : [{ name: basename(file), result: frames && score(replay(frames)) }];
  });
  console.log(table(rows));
}
