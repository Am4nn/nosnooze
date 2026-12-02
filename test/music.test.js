import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seededRng } from './helpers/body.js';
import { isSong, played, queue, settle, skip, sync, update, view } from '../server/music.js';

const FILES = ['b.mp3', 'e.wav', 'a.mp3', 'd.ogg', 'c.m4a'];
const NAMES = ['a.mp3', 'b.mp3', 'c.m4a', 'd.ogg', 'e.wav'];

const load = (saved, files = FILES, rng = seededRng(1)) => settle(sync(saved, files), rng);
const change = (music, body, rng = seededRng(1)) => settle(update(music, body, rng).music, rng);
// The alarm page plays the queue it was given from the top, going round again at its end, and reports each song as it
// starts; the next read settles what it heard.
function morning(music, count, rng = seededRng(1)) {
  const list = queue(music);
  for (let i = 0; i < count; i++) music = played(music, list[i % list.length], 0);
  return settle(music, rng);
}

test('mp3, m4a, ogg and wav files are songs; nothing else is', () => {
  assert.deepEqual(['a.mp3', 'B.M4A', 'c.ogg', 'd.WAV', 'e.flac', 'notes.txt', 'mp3'].filter(isSong), ['a.mp3', 'B.M4A', 'c.ogg', 'd.WAV']);
});

test('with nothing saved, the songs play in order of name, numbers counted as numbers', () => {
  const music = load(null);
  assert.deepEqual(music.order, NAMES);
  assert.equal(music.mode, 'order');
  assert.equal(music.start, 'continue');
  assert.deepEqual(queue(music), NAMES);
  assert.deepEqual(load(null, ['Track 10.mp3', 'Track 2.mp3']).order, ['Track 2.mp3', 'Track 10.mp3']);
});

test('the next alarm continues after the song the last one stopped on, and the list goes round', () => {
  let music = morning(load(null), 3);
  assert.deepEqual(queue(music), ['d.ogg', 'e.wav', 'a.mp3', 'b.mp3', 'c.m4a']);
  assert.deepEqual(view(music).last, { song: 'c.m4a', atSec: 0 });
  music = morning(music, 4);
  assert.deepEqual(queue(music), ['c.m4a', 'd.ogg', 'e.wav', 'a.mp3', 'b.mp3']);
});

test('reports for the song still playing only move its time on', () => {
  let music = load(null);
  for (const atSec of [0, 15, 30, 42]) music = played(music, 'a.mp3', atSec);
  music = settle(music, seededRng(1));
  assert.deepEqual(queue(music), ['b.mp3', 'c.m4a', 'd.ogg', 'e.wav', 'a.mp3']);
  assert.deepEqual(view(music).last, { song: 'a.mp3', atSec: 42 });
});

test('up next keeps the order it showed: an alarm only adds the songs it played to the next pass', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seededRng(seed);
    let music = morning(change(load(null), { mode: 'shuffle' }, rng), 3, rng);
    const drawn = music.nextCycle;
    const [first] = queue(music);
    for (const atSec of [0, 15, 30]) music = played(music, first, atSec);
    music = settle(music, rng);
    assert.deepEqual(music.nextCycle.filter((name) => name !== first), drawn, `seed ${seed}`);
  }
});

test('from the top, every alarm starts at the first song again', () => {
  let music = change(load(null), { start: 'top' });
  music = morning(music, 2);
  assert.deepEqual(queue(music), NAMES);
  assert.equal(view(music).last.song, 'b.mp3');
});

test('a morning that goes round the whole list keeps the server in step with the page', () => {
  const music = morning(load(null), 7);
  assert.deepEqual(queue(music), ['c.m4a', 'd.ogg', 'e.wav', 'a.mp3', 'b.mp3']);
});

test('shuffle plays every song once a cycle, a fresh order each cycle, never the same song twice in a row', () => {
  const orders = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const rng = seededRng(seed);
    let music = change(load(null), { mode: 'shuffle' }, rng);
    const heard = [];
    for (let day = 0; day < 12; day++) {
      const count = 1 + Math.floor(rng() * 3);
      const list = queue(music);
      assert.deepEqual([...list].sort(), NAMES);
      for (let i = 0; i < count; i++) heard.push(list[i % list.length]);
      music = morning(music, count, rng);
    }
    for (let i = 1; i < heard.length; i++) assert.notEqual(heard[i], heard[i - 1], `seed ${seed}: ${heard}`);
    for (let at = 0; at + NAMES.length <= heard.length; at += NAMES.length) {
      const cycle = heard.slice(at, at + NAMES.length);
      assert.deepEqual([...cycle].sort(), NAMES, `seed ${seed}: ${heard}`);
      orders.add(String(cycle));
    }
  }
  assert.ok(orders.size > 20);
});

test('from the top with nothing in a fixed place, every alarm draws a fresh order that never starts with the song last heard', () => {
  for (const mode of ['shuffle', 'pinned']) {
    const firsts = new Set();
    for (let seed = 1; seed <= 20; seed++) {
      const rng = seededRng(seed);
      let music = change(load(null), { mode, start: 'top' }, rng);
      for (let day = 0; day < 5; day++) {
        music = morning(music, 2, rng);
        const list = queue(music);
        assert.deepEqual([...list].sort(), NAMES);
        assert.notEqual(list[0], view(music).last.song, `${mode} seed ${seed}`);
        firsts.add(list[0]);
      }
    }
    assert.equal(firsts.size, NAMES.length, mode);
  }
});

test('mine first: the pinned songs open every cycle in list order, then the rest come shuffled', () => {
  const rests = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seededRng(seed);
    let music = change(load(null), { mode: 'pinned', pinned: ['d.ogg', 'b.mp3'] }, rng);
    assert.deepEqual(music.pinned, ['b.mp3', 'd.ogg']);
    for (let cycle = 0; cycle < 3; cycle++) {
      const list = queue(music);
      assert.deepEqual(list.slice(0, 2), ['b.mp3', 'd.ogg']);
      assert.deepEqual(list.slice(2).sort(), ['a.mp3', 'c.m4a', 'e.wav']);
      rests.add(String(list.slice(2)));
      music = morning(morning(music, 3, rng), 2, rng);
    }
  }
  assert.ok(rests.size > 3);
});

test('in Mine first, moving a song that is not pinned changes nothing that plays; reordering the pinned ones redraws the pass', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const rng = seededRng(seed);
    const music = morning(change(load(null), { mode: 'pinned', pinned: ['b.mp3', 'd.ogg'] }, rng), 3, rng);
    assert.deepEqual(queue(change(music, { order: ['e.wav', 'a.mp3', 'b.mp3', 'c.m4a', 'd.ogg'] }, rng)), queue(music), `seed ${seed}`);
    assert.deepEqual(queue(change(music, { order: ['a.mp3', 'd.ogg', 'c.m4a', 'b.mp3', 'e.wav'] }, rng)).slice(0, 2), ['d.ogg', 'b.mp3'], `seed ${seed}`);
  }
});

test('a song picked for the next alarm plays first and once, then the usual order goes on', () => {
  let music = change(morning(load(null), 2), { nextOnce: 'e.wav' });
  assert.deepEqual(queue(music), ['e.wav', 'c.m4a', 'd.ogg', 'a.mp3', 'b.mp3']);
  music = morning(music, 2);
  assert.equal(music.nextOnce, null);
  assert.deepEqual(queue(music), ['d.ogg', 'a.mp3', 'b.mp3', 'c.m4a', 'e.wav']);
});

test('a skipped song leaves this cycle and comes back in its place in the next', () => {
  let music = settle(skip(load(null), 'b.mp3'), seededRng(1));
  assert.deepEqual(queue(music), ['a.mp3', 'c.m4a', 'd.ogg', 'e.wav', 'b.mp3']);
  music = morning(music, 2);
  assert.deepEqual(queue(music), ['d.ogg', 'e.wav', 'a.mp3', 'b.mp3', 'c.m4a']);
  const picked = change(load(null), { nextOnce: 'c.m4a' });
  assert.equal(skip(picked, 'c.m4a').nextOnce, null);
});

test('up next can be put in a new order, around a picked song that stays first', () => {
  let music = change(load(null), { upNext: ['c.m4a', 'a.mp3', 'b.mp3'] });
  assert.deepEqual(queue(music), ['c.m4a', 'a.mp3', 'b.mp3', 'd.ogg', 'e.wav']);
  music = change(music, { nextOnce: 'd.ogg' });
  music = change(music, { upNext: ['b.mp3', 'a.mp3', 'c.m4a'] });
  assert.deepEqual(queue(music), ['d.ogg', 'b.mp3', 'a.mp3', 'c.m4a', 'e.wav']);
  music = change(music, { nextOnce: null });
  assert.deepEqual(queue(music), ['b.mp3', 'a.mp3', 'c.m4a', 'd.ogg', 'e.wav']);
  assert.match(update(music, { upNext: ['a.mp3', 'c.m4a'] }, seededRng(1)).error, /changed/);
});

test('a new order takes effect at once and still continues after the last song; in shuffle it changes nothing that plays', () => {
  let music = change(morning(load(null), 1), { order: ['b.mp3', 'a.mp3', 'e.wav', 'd.ogg', 'c.m4a'] });
  assert.deepEqual(queue(music), ['e.wav', 'd.ogg', 'c.m4a', 'b.mp3', 'a.mp3']);
  const shuffled = change(load(null), { mode: 'shuffle' });
  assert.deepEqual(queue(change(shuffled, { order: [...NAMES].reverse() })), queue(shuffled));
});

test('a list from a page that missed a folder change still counts; anything else unusual is refused', () => {
  const music = load(null);
  assert.deepEqual(update(music, { order: ['c.m4a', 'gone.mp3', 'a.mp3', 'c.m4a'] }, seededRng(1)).music.order, ['c.m4a', 'a.mp3', 'b.mp3', 'd.ogg', 'e.wav']);
  assert.deepEqual(update(music, { pinned: ['gone.mp3', 'e.wav'] }, seededRng(1)).music.pinned, ['e.wav']);
  for (const body of [{ mode: 'loop' }, { start: 'middle' }, { order: 'a.mp3' }, { pinned: [1] }, { nextOnce: 'gone.mp3' }, { upNext: [null] }]) {
    assert.ok(update(music, body, seededRng(1)).error, JSON.stringify(body));
  }
});

test('the folder is the truth: new files join at the end, removed ones drop out everywhere', () => {
  let music = change(morning(load(null), 3), { mode: 'pinned', pinned: ['c.m4a', 'e.wav'], nextOnce: 'c.m4a' });
  music = load(music, ['a.mp3', 'b.mp3', 'd.ogg', 'e.wav', 'f.mp3', '0.mp3']);
  assert.deepEqual(music.order, ['a.mp3', 'b.mp3', 'd.ogg', 'e.wav', '0.mp3', 'f.mp3']);
  assert.deepEqual(music.pinned, ['e.wav']);
  assert.equal(music.nextOnce, null);
  assert.deepEqual(view(music).last, null);
  assert.deepEqual(queue(music).slice(-2), ['0.mp3', 'f.mp3']);
  assert.deepEqual([...queue(music)].sort(), [...music.order].sort());
});

test('a damaged saved file reads as the defaults, with each song once', () => {
  const music = load({ mode: 'loud', order: 'x', start: 7, place: { song: 'a.mp3', atSec: -3 }, cycle: ['a.mp3', 'a.mp3', 9] });
  assert.equal(music.mode, 'order');
  assert.equal(music.start, 'continue');
  assert.deepEqual(music.order, NAMES);
  assert.deepEqual(view(music).last, { song: 'a.mp3', atSec: 0 });
  assert.deepEqual([...queue(music)].sort(), NAMES);
  assert.deepEqual(queue(load('nonsense')), NAMES);
});

test('the page sees the settings, every song, the next six and where the last alarm stopped', () => {
  const files = ['1.mp3', '2.mp3', '3.mp3', '4.mp3', '5.mp3', '6.mp3', '7.mp3'];
  const music = load(null, files);
  assert.deepEqual(view(music), {
    settings: { mode: 'order', order: files, pinned: [], start: 'continue', nextOnce: null },
    songs: files.map((name) => ({ name })),
    upNext: files.slice(0, 6),
    last: null,
  });
  assert.deepEqual(view(load(null, [])).upNext, []);
});
