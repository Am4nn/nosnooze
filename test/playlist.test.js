import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveTo, nextSong, songTime, songTitle } from '../public/js/logic/playlist.js';

const QUEUE = ['a.mp3', 'b.mp3', 'c.mp3'];

test('the songs play in queue order and start over after the last', () => {
  const order = [];
  let index = -1;
  for (let i = 0; i < 7; i++) order.push(QUEUE[(index = nextSong(QUEUE, index, new Set()))]);
  assert.deepEqual(order, ['a.mp3', 'b.mp3', 'c.mp3', 'a.mp3', 'b.mp3', 'c.mp3', 'a.mp3']);
});

test('a song that would not play is passed over, also when going round', () => {
  assert.equal(nextSong(QUEUE, -1, new Set(['a.mp3'])), 1);
  assert.equal(nextSong(QUEUE, 0, new Set(['b.mp3'])), 2);
  assert.equal(nextSong(QUEUE, 1, new Set(['c.mp3', 'a.mp3'])), 1);
});

test('with no song that plays there is none to play; a single song plays again', () => {
  assert.equal(nextSong(QUEUE, 0, new Set(QUEUE)), null);
  assert.equal(nextSong([], -1, new Set()), null);
  assert.equal(nextSong(['a.mp3'], 0, new Set()), 0);
});

test('a song shows by its file name without the extension, and its times as minutes and seconds', () => {
  assert.equal(songTitle('Lovely Day.mp3'), 'Lovely Day');
  assert.equal(songTitle('Mr. Blue Sky.M4A'), 'Mr. Blue Sky');
  assert.deepEqual([0, 9.7, 102, 600].map(songTime), ['0:00', '0:09', '1:42', '10:00']);
});

test('moving a song takes it out and puts it in at the new place', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveTo(['a', 'b', 'c', 'd'], 3, 1), ['a', 'd', 'b', 'c']);
  assert.deepEqual(moveTo(['a', 'b'], 1, 1), ['a', 'b']);
});
