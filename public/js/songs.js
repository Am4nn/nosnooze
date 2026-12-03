// The alarm's songs: played through in the order the server gives and started over at its end. Each next song is loaded
// while the one before plays, so a change of song needs nothing from the server. A song that doesn't load in time, won't
// decode or start, or is over within a second (a near-empty file) is passed over for good. It is never silent: while the
// next song is still loading, or when no song will play, a plain beep sounds instead.
import { nextSong } from './logic/playlist.js';

const LOAD_TIMEOUT_MS = 10_000;
// Often enough that where the alarm stopped is right to within a few seconds' worth of song.
const REPORT_EVERY_MS = 15_000;
const MIN_PLAY_MS = 1000;

async function fetchFromServer(name, signal) {
  const res = await fetch(`/api/song/${encodeURIComponent(name)}`, { signal });
  if (!res.ok) throw new Error(`song ${res.status}`);
  return res.blob();
}

const openBlob = (blob) => new Audio(URL.createObjectURL(blob));

function release(audio) {
  audio.pause();
  if (audio.src?.startsWith('blob:')) URL.revokeObjectURL(audio.src);
}

// Ready once the browser can play it through; one that fails or runs out of time is turned down.
function whenReady(audio, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    audio.addEventListener('canplaythrough', resolve, { once: true });
    audio.addEventListener('error', reject, { once: true });
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

// The log names a song by its place in the queue: the file names are the user's own.
export function playSongs(queue, { level, report, beep, log, fetchSong = fetchFromServer, open = openBlob, reportEveryMs = REPORT_EVERY_MS, now = () => performance.now() }) {
  const broken = new Set();
  let volume = level;
  let stopped = false;
  let current = null;
  let next = null;
  let tone = null;

  // The first song after `index` that loads and decodes in time.
  async function loadAfter(index) {
    for (let at = nextSong(queue, index, broken); at !== null && !stopped; at = nextSong(queue, at, broken)) {
      const signal = AbortSignal.timeout(LOAD_TIMEOUT_MS);
      let audio = null;
      try {
        audio = open(await fetchSong(queue[at], signal));
        await whenReady(audio, signal);
        return { index: at, audio };
      } catch {
        if (audio) release(audio);
        broken.add(queue[at]);
        log.warn('song broken', { index: at, why: 'load' });
      }
    }
    return null;
  }

  // `done` says whether a song has to be waited for.
  function load(index) {
    const loading = { done: false };
    loading.track = loadAfter(index).then((track) => {
      loading.done = true;
      return track;
    });
    return loading;
  }

  function sounding(on) {
    if (on && !tone) {
      log.info('beep');
      tone = beep();
      tone.set(volume);
    } else if (!on && tone) {
      tone.stop();
      tone = null;
    }
  }

  async function playFrom(loading) {
    const track = await loading.track;
    if (stopped) return track && release(track.audio);
    if (!track) return sounding(true);
    // In a one-song queue the next copy was loaded before this song turned out to be broken.
    if (broken.has(queue[track.index])) {
      release(track.audio);
      return playFrom(load(track.index));
    }
    track.audio.volume = volume;
    try {
      await track.audio.play();
    } catch {
      release(track.audio);
      broken.add(queue[track.index]);
      log.warn('song broken', { index: track.index, why: 'play' });
      return playFrom(load(track.index));
    }
    if (stopped) return release(track.audio);
    sounding(false);
    log.info('song start', { index: track.index });
    const playing = { ...track, startedAt: now() };
    current = playing;
    report(queue[track.index], 0);
    track.audio.addEventListener('ended', () => finish(playing, false), { once: true });
    track.audio.addEventListener('error', () => finish(playing, true), { once: true });
    next = load(track.index);
  }

  function finish(track, failed) {
    if (stopped || current !== track) return;
    report(queue[track.index], Math.floor(track.audio.currentTime));
    if (failed || now() - track.startedAt < MIN_PLAY_MS) {
      broken.add(queue[track.index]);
      log.warn('song broken', { index: track.index, why: failed ? 'error' : 'short' });
    }
    release(track.audio);
    current = null;
    if (!next.done) sounding(true);
    playFrom(next);
  }

  const timer = setInterval(() => current && report(queue[current.index], Math.floor(current.audio.currentTime)), reportEveryMs);
  playFrom(load(-1));

  return {
    set(v) {
      volume = v;
      if (current) current.audio.volume = v;
      tone?.set(v);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      if (current) {
        report(queue[current.index], Math.floor(current.audio.currentTime));
        release(current.audio);
        current = null;
      }
      sounding(false);
      next?.track.then((track) => track && release(track.audio));
    },
  };
}
