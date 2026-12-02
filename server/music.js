// The songs folder as a playlist. `cycle` is what is left of the current pass through the songs, `nextCycle` the next
// pass as far as it is drawn, and `heard` what an alarm played since the list was last read. Every song is in exactly
// one of the three, so the queue always holds each song once.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.js';

const FILE = 'music';
const MODES = ['order', 'shuffle', 'pinned'];
const STARTS = ['continue', 'top'];
const UP_NEXT = 6;
const byName = new Intl.Collator(undefined, { numeric: true }).compare;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isNames = (value) => Array.isArray(value) && value.every((name) => typeof name === 'string');
const insert = (list, at, name) => [...list.slice(0, at), name, ...list.slice(at)];

export const isSong = (name) => /\.(mp3|m4a|ogg|wav)$/i.test(name);
export const songsDir = () => join(store.dataDir(), 'songs');

// Only plain files listed in the folder qualify, so a link or a crafted name cannot reach anything outside it.
export function listSongs() {
  try {
    return readdirSync(songsDir(), { withFileTypes: true }).filter((entry) => entry.isFile() && isSong(entry.name)).map((entry) => entry.name);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// The list order gives a song its place; a shuffled song has none, so it may land anywhere among the other shuffled ones.
function rankOf(music) {
  const position = new Map(music.order.map((name, i) => [name, i]));
  const pinned = new Set(music.pinned);
  return (name) => (music.mode === 'order' || (music.mode === 'pinned' && pinned.has(name)) ? position.get(name) : Infinity);
}

function placeSong(list, name, rank, rng) {
  const own = rank(name);
  if (own !== Infinity) {
    const after = list.findIndex((other) => rank(other) > own);
    return insert(list, after < 0 ? list.length : after, name);
  }
  const shuffled = list.findIndex((other) => rank(other) === Infinity);
  const from = shuffled < 0 ? list.length : shuffled;
  return insert(list, from + Math.floor(rng() * (list.length - from + 1)), name);
}

// The song just heard never opens the next pass, so no song plays twice in a row.
const avoidFirst = (list, last) => (list.length > 1 && list[0] === last ? [list[1], list[0], ...list.slice(2)] : list);

// From the top, a pass that opens with a song in a fixed place always opens with it. Continuing picks up after the last
// song when it has a fixed place; otherwise the pass starts over.
function freshCycle(music, rng) {
  const rank = rankOf(music);
  const all = music.order.reduce((list, name) => placeSong(list, name, rank, rng), []);
  const last = music.place.song;
  if (music.start === 'top' && rank(all[0]) !== Infinity) return { cycle: all, nextCycle: [] };
  if (music.start === 'continue' && last !== null && rank(last) !== Infinity) {
    const at = all.indexOf(last) + 1;
    return { cycle: all.slice(at), nextCycle: all.slice(0, at) };
  }
  return { cycle: avoidFirst(all, last), nextCycle: [] };
}

// Whatever is saved is checked against the folder: new files join at the end, by name, and removed ones drop out.
export function sync(saved, files) {
  const known = new Set(files);
  const kept = (list) => (Array.isArray(list) ? [...new Set(list)].filter((name) => known.has(name)) : []);
  const savedOrder = kept(saved?.order);
  const order = [...savedOrder, ...files.filter((name) => !savedOrder.includes(name)).sort(byName)];
  const pinned = new Set(kept(saved?.pinned));
  const cycle = kept(saved?.cycle);
  const nextCycle = kept(saved?.nextCycle).filter((name) => !cycle.includes(name));
  const heard = kept(saved?.heard).filter((name) => !cycle.includes(name) && !nextCycle.includes(name));
  const placed = new Set([...cycle, ...nextCycle, ...heard]);
  const { song, atSec } = saved?.place ?? {};
  return {
    mode: MODES.includes(saved?.mode) ? saved.mode : 'order',
    order,
    pinned: order.filter((name) => pinned.has(name)),
    start: STARTS.includes(saved?.start) ? saved.start : 'continue',
    nextOnce: known.has(saved?.nextOnce) ? saved.nextOnce : null,
    place: known.has(song) ? { song, atSec: Number.isFinite(atSec) && atSec >= 0 ? atSec : 0 } : { song: null, atSec: 0 },
    cycle: [...cycle, ...order.filter((name) => !placed.has(name))],
    nextCycle,
    heard,
  };
}

// What was heard moves into the next pass, which takes over once this one is used up. From the top, any alarm that
// played starts the next one over.
export function settle(music, rng) {
  if (music.start === 'top' && music.heard.length) return { ...music, ...freshCycle(music, rng), heard: [] };
  const rank = rankOf(music);
  const nextCycle = music.heard.reduce((list, name) => placeSong(list, name, rank, rng), music.nextCycle);
  if (music.cycle.length) return { ...music, nextCycle, heard: [] };
  return { ...music, cycle: avoidFirst(nextCycle, music.place.song), nextCycle: [], heard: [] };
}

export function queue({ nextOnce, cycle, nextCycle, heard }) {
  const rest = [...cycle, ...nextCycle, ...heard].filter((name) => name !== nextOnce);
  return nextOnce ? [nextOnce, ...rest] : rest;
}

// The alarm page plays the queue it was handed, going round again at its end, so everything up to the song it names has
// played. Moving those to the end, in the order they played, keeps the server's queue the page's queue turned round.
export function played(music, song, atSec) {
  const place = { song, atSec };
  // The song now playing is the last one heard; a report on how far it has got moves nothing.
  if (music.heard.at(-1) === song) return { ...music, place };
  const list = queue(music);
  const done = list.slice(0, list.indexOf(song) + 1);
  let { cycle, nextCycle, heard } = music;
  for (const name of done) {
    // The page has gone on into the next pass.
    if (!cycle.length) [cycle, nextCycle, heard] = [[...nextCycle, ...heard], [], []];
    [cycle, nextCycle, heard] = [cycle, nextCycle, heard].map((part) => part.filter((other) => other !== name));
    heard = [...heard, name];
  }
  // A picked song is always first, so once anything has played it has had its turn.
  return { ...music, place, nextOnce: done.length ? null : music.nextOnce, cycle, nextCycle, heard };
}

// A skipped song waits behind every other one.
export function skip(music, name) {
  const without = (part) => part.filter((other) => other !== name);
  return { ...music, nextOnce: music.nextOnce === name ? null : music.nextOnce, cycle: without(music.cycle), nextCycle: [...without(music.nextCycle), name] };
}

// The page moves songs within the first few of up next; a picked song keeps its own place in the list underneath.
function reorder(music, names) {
  const all = [...music.cycle, ...music.nextCycle];
  const rest = all.filter((name) => name !== music.nextOnce);
  if (!same([...names].sort(), rest.slice(0, names.length).sort())) return null;
  const list = [...names, ...rest.slice(names.length)];
  if (music.nextOnce) list.splice(all.indexOf(music.nextOnce), 0, music.nextOnce);
  return { ...music, cycle: list.slice(0, music.cycle.length), nextCycle: list.slice(music.cycle.length) };
}

// Changes that alter how a pass is drawn redraw it now, so up next shows what the next alarm will play. In Mine first only
// the pinned songs keep the list order, so moving any other song changes nothing.
const redraws = (before, after) => before.mode !== after.mode || before.start !== after.start
  || (after.mode === 'order' && !same(before.order, after.order)) || (after.mode === 'pinned' && !same(before.pinned, after.pinned));

export function update(music, body, rng) {
  const { mode = music.mode, start = music.start, order, pinned, nextOnce = music.nextOnce, upNext } = body ?? {};
  if (!MODES.includes(mode)) return { error: `mode must be one of ${MODES.join(', ')}` };
  if (!STARTS.includes(start)) return { error: `start must be one of ${STARTS.join(', ')}` };
  if ([order, pinned, upNext].some((list) => list !== undefined && !isNames(list))) return { error: 'order, pinned and upNext must be lists of song names' };
  if (nextOnce !== null && !music.order.includes(nextOnce)) return { error: 'nextOnce must be a song in the folder, or null' };
  // A list from a page that missed a folder change still counts: songs it leaves out keep their turn after it.
  const newOrder = order ? [...new Set([...order.filter((name) => music.order.includes(name)), ...music.order])] : music.order;
  const newPinned = pinned ? newOrder.filter((name) => pinned.includes(name)) : newOrder.filter((name) => music.pinned.includes(name));
  let next = { ...music, mode, start, nextOnce, order: newOrder, pinned: newPinned };
  if (redraws(music, next)) next = { ...next, ...freshCycle(next, rng) };
  if (upNext) next = reorder(next, upNext);
  return next ? { music: next } : { error: 'Up next has changed since the page loaded' };
}

export const view = (music) => ({
  settings: { mode: music.mode, order: music.order, pinned: music.pinned, start: music.start, nextOnce: music.nextOnce },
  songs: music.order.map((name) => ({ name })),
  upNext: queue(music).slice(0, UP_NEXT),
  last: music.place.song ? music.place : null,
});

// A read settles and keeps the result, so the order a shuffle drew is the one the page shows and the alarm plays. While an
// alarm is on nothing is settled or written: its queue must stay the one the page is playing, and as it is it already
// goes on after the last song reported. A damaged file reads as the defaults, and one that can't be written is still
// read, rather than costing the morning its songs.
export function readMusic(alarmOn) {
  const saved = store.readSafely(FILE, null);
  const synced = sync(saved, listSongs());
  if (alarmOn) return synced;
  const music = settle(synced, Math.random);
  try {
    if (!same(music, saved)) store.write(FILE, music);
  } catch (error) {
    console.error(`music.json could not be saved: ${error.message}`);
  }
  return music;
}

export function saveMusic(music) {
  const settled = settle(music, Math.random);
  store.write(FILE, settled);
  return settled;
}

// Not settled here: until the alarm is over the queue must stay the one the page is playing.
export function recordPlayed(song, atSec) {
  store.write(FILE, played(sync(store.readSafely(FILE, null), listSongs()), song, atSec));
}
