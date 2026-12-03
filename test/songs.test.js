import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playSongs } from '../public/js/songs.js';

// A stand-in for an <audio> element: it says whether it can play once loaded, and the test ends it by hand.
class FakeAudio extends EventTarget {
  constructor(name, plan) {
    super();
    this.name = name;
    this.plan = plan;
    this.volume = 1;
    this.currentTime = 0;
    this.paused = true;
    setTimeout(() => {
      this.ready = plan.decodes !== false;
      this.dispatchEvent(new Event(this.ready ? 'canplaythrough' : 'error'));
    });
  }

  play() {
    if (this.plan.starts === false) return Promise.reject(new Error('NotSupportedError'));
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  end(atSec) {
    this.currentTime = atSec;
    this.paused = true;
    this.dispatchEvent(new Event('ended'));
  }
}

// Each file plans how it behaves: `load` is 'ok' (default), 'gate' (answers only when the test says) or 'missing';
// `delayMs` answers late. The player keeps its real load limit, which no fake song comes near however busy the laptop,
// so a song runs out of time only when a test says so.
function rig(t, files, options = {}) {
  const audios = [];
  const reports = [];
  const fetched = [];
  const tones = [];
  const logs = [];
  const gates = new Map();
  let clock = 0;
  const player = playSongs(Object.keys(files), {
    level: 0.4,
    report: (song, atSec) => reports.push([song, atSec]),
    log: { info: (...line) => logs.push(line), warn: (...line) => logs.push(line) },
    beep: () => {
      const tone = { level: null, on: true, set: (v) => (tone.level = v), stop: () => (tone.on = false) };
      tones.push(tone);
      return tone;
    },
    fetchSong: (name) => {
      fetched.push(name);
      const plan = files[name];
      if (plan.load === 'missing') return Promise.reject(new Error('song 404'));
      return new Promise((resolve, reject) => {
        if (plan.load === 'gate') gates.set(name, { pass: () => resolve(name), fail: reject });
        else setTimeout(() => resolve(name), plan.delayMs ?? 0);
      });
    },
    open: (name) => {
      const audio = new FakeAudio(name, files[name]);
      audios.push(audio);
      return audio;
    },
    now: () => clock,
    ...options,
  });
  t.after(() => player.stop());
  const playing = () => audios.filter((audio) => !audio.paused).map((audio) => audio.name);
  const until = async (done, what) => {
    for (let i = 0; i < 300 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 2));
    assert.ok(done(), what);
  };
  // Loaded, and the player has taken note of it.
  const loaded = async (count) => {
    await until(() => audios.filter((audio) => audio.ready).length >= count, `${count} songs loaded`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const ending = (name, atSec) => {
    clock += atSec * 1000;
    audios.findLast((audio) => audio.name === name && !audio.paused).end(atSec);
  };
  // A gated song finishes loading only when let through, so a test can hold it back for as long as it needs, or fails the
  // way a load past its time limit does.
  const letThrough = (name) => gates.get(name).pass();
  const runOutOfTime = (name) => gates.get(name).fail(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
  return { player, audios, reports, fetched, tones, logs, playing, until, loaded, ending, letThrough, runOutOfTime };
}

const soundingTones = (tones) => tones.filter((tone) => tone.on).length;

test('the songs play through in queue order and start over at the end, each loaded while the one before plays', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'b.mp3': {} });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  await r.loaded(2);
  const fetchedBefore = r.fetched.length;
  r.ending('a.mp3', 180);
  assert.equal(soundingTones(r.tones), 0, 'b was ready, so there is no gap to fill');
  assert.equal(r.fetched.length, fetchedBefore, 'nothing is asked of the server at the change');
  await r.until(() => r.playing()[0] === 'b.mp3', 'b plays');
  r.ending('b.mp3', 200);
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays again');
  assert.deepEqual(r.reports, [['a.mp3', 0], ['a.mp3', 180], ['b.mp3', 0], ['b.mp3', 200], ['a.mp3', 0]]);
  assert.equal(soundingTones(r.tones), 0);
  r.player.stop();
});

test('a song that does not load in time, will not decode, or will not start is passed over for good', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'slow.mp3': { load: 'gate' }, 'gone.mp3': { load: 'missing' }, 'bad.mp3': { decodes: false }, 'mute.mp3': { starts: false }, 'c.mp3': {} });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  await r.until(() => r.fetched.includes('slow.mp3'), 'the slow song is loading');
  r.runOutOfTime('slow.mp3');
  await r.until(() => r.fetched.includes('mute.mp3'), 'the songs that fail to load are passed over while a plays');
  r.ending('a.mp3', 120);
  await r.until(() => r.playing()[0] === 'c.mp3', 'c plays');
  r.ending('c.mp3', 120);
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays again');
  await r.loaded(4);
  for (const name of ['slow.mp3', 'gone.mp3', 'bad.mp3', 'mute.mp3']) assert.equal(r.fetched.filter((other) => other === name).length, 1, name);
  r.player.stop();
});

test('a song over within a second counts as broken; with every song like that the beep takes over at the alarm level', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'b.mp3': {} });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  await r.loaded(2);
  r.ending('a.mp3', 0.3);
  await r.until(() => r.playing()[0] === 'b.mp3', 'b plays');
  await r.loaded(3);
  r.ending('b.mp3', 0.2);
  await r.until(() => soundingTones(r.tones) === 1, 'the beep sounds');
  assert.equal(r.tones.length, 1, 'no beep was needed before');
  assert.equal(r.tones[0].level, 0.4);
  assert.deepEqual(r.playing(), []);
  r.player.set(0.9);
  assert.equal(r.tones[0].level, 0.9);
  r.player.stop();
  assert.equal(soundingTones(r.tones), 0);
});

test('with no songs, or none that loads, the beep sounds at once', async (t) => {
  for (const files of [{}, { 'gone.mp3': { load: 'missing' }, 'bad.mp3': { decodes: false } }]) {
    const r = rig(t, files);
    await r.until(() => soundingTones(r.tones) === 1, 'the beep sounds');
    assert.equal(r.tones[0].level, 0.4);
    r.player.stop();
  }
});

test('when a song ends before the next has loaded, the beep fills the gap until it starts', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'b.mp3': { load: 'gate' } });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  r.ending('a.mp3', 60);
  assert.equal(soundingTones(r.tones), 1);
  await r.until(() => r.fetched.includes('b.mp3'), 'b is loading');
  r.letThrough('b.mp3');
  await r.until(() => r.playing()[0] === 'b.mp3', 'b plays');
  assert.equal(soundingTones(r.tones), 0);
  r.player.stop();
});

test('the volume belongs to the alarm: it carries from one song to the next', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'b.mp3': {} });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  assert.equal(r.audios[0].volume, 0.4);
  r.player.set(0.75);
  assert.equal(r.audios[0].volume, 0.75);
  await r.loaded(2);
  r.ending('a.mp3', 90);
  await r.until(() => r.playing()[0] === 'b.mp3', 'b plays');
  assert.equal(r.audios[1].volume, 0.75);
  r.player.stop();
});

test('how far the song has got is reported while it plays, and stopping reports where it stopped', async (t) => {
  const r = rig(t, { 'a.mp3': {}, 'b.mp3': {} }, { reportEveryMs: 5 });
  await r.until(() => r.playing()[0] === 'a.mp3', 'a plays');
  r.audios[0].currentTime = 42.6;
  await r.until(() => r.reports.some(([, atSec]) => atSec === 42), 'progress reported');
  r.audios[0].currentTime = 102.2;
  r.player.stop();
  assert.deepEqual(r.reports.at(-1), ['a.mp3', 102]);
  assert.deepEqual(r.playing(), []);
  const count = r.reports.length;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(r.reports.length, count);
});

test('nothing starts once stopped, even a song that was still loading', async (t) => {
  const r = rig(t, { 'a.mp3': { delayMs: 15 } });
  r.player.stop();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(r.playing(), []);
  assert.equal(soundingTones(r.tones), 0);
  assert.deepEqual(r.reports, []);
});

test('the log names each song by its place in the queue, never by its file name', async (t) => {
  const r = rig(t, { 'Our Song.mp3': {}, 'Bad Song.mp3': { decodes: false } });
  await r.until(() => r.logs.length === 2, 'the first song starts and the second is passed over');
  assert.deepEqual(r.logs, [['song start', { index: 0 }], ['song broken', { index: 1, why: 'load' }]]);
  const silent = rig(t, { 'Gone Song.mp3': { load: 'missing' } });
  await silent.until(() => silent.logs.length === 2, 'the only song is passed over and the beep takes its place');
  assert.deepEqual(silent.logs, [['song broken', { index: 0, why: 'load' }], ['beep']]);
  assert.ok(![...r.logs, ...silent.logs].some((line) => JSON.stringify(line).includes('.mp3')));
});
