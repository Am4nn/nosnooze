// The voice guide's player: one line at a time from a queue, at the laptop's own level. A line whose recording won't play
// is read by the laptop's own voice instead, and is skipped when it has none. Nothing here throws into the page.
import { enqueue, LINES } from './logic/voice.js';

// The song fades out over this long before a line starts, and back in after the last one.
export const FADE_MS = 300;
// A line that never reports its end must not hold the song down.
const MAX_LINE_MS = 15_000;
const LEVEL_TIMEOUT_MS = 2000;
const SPEECH_RATE = 0.9;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// While it rings the laptop is at the alarm volume, so a line plays at the share of it that is their own level. Once their
// level is back, or when none was kept, a line plays as it is.
async function gain(alarmVolume) {
  try {
    const res = await fetch('/api/voice/level', { signal: AbortSignal.timeout(LEVEL_TIMEOUT_MS) });
    const level = res.ok ? (await res.json()).level : null;
    return typeof level === 'number' ? Math.min(1, level / alarmVolume) : 1;
  } catch {
    return 1;
  }
}

// Resolves true once the recording has played, false when it would not play.
function playRecording(id, volume) {
  const audio = new Audio(`/api/voice/${id}`);
  audio.volume = volume;
  return new Promise((resolve) => {
    const end = (played) => {
      clearTimeout(timer);
      audio.pause();
      resolve(played);
    };
    const timer = setTimeout(() => end(true), MAX_LINE_MS);
    audio.addEventListener('ended', () => end(true), { once: true });
    audio.addEventListener('error', () => end(false), { once: true });
    audio.play().catch(() => end(false));
  });
}

// Only a voice on the laptop itself, so nothing leaves it while the alarm runs.
function speak(id, volume) {
  const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('en'));
  if (!voice) return Promise.resolve();
  const line = Object.assign(new SpeechSynthesisUtterance(LINES[id]), { voice, rate: SPEECH_RATE, volume });
  return new Promise((resolve) => {
    const end = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      speechSynthesis.cancel();
      end();
    }, MAX_LINE_MS);
    line.addEventListener('end', end);
    line.addEventListener('error', end);
    speechSynthesis.speak(line);
  });
}

// `alarmVolume` is the level the alarm sets the laptop to while it rings.
export function createVoice({ alarmVolume }) {
  let queue = [];
  let speaking = false;
  // Chrome lists its voices only once asked, so it is asked before a line needs one.
  globalThis.speechSynthesis?.getVoices();

  async function run() {
    speaking = true;
    await wait(FADE_MS);
    while (queue.length) {
      const id = queue.shift();
      try {
        const volume = await gain(alarmVolume);
        if (!(await playRecording(id, volume))) await speak(id, volume);
      } catch {
        // A line that fails is skipped: the guide must never stop the alarm.
      }
    }
    speaking = false;
  }

  return {
    // True from the moment a line is asked for until the last one is over, so the song is down before it starts.
    get speaking() {
      return speaking;
    },
    say(ids) {
      queue = enqueue(queue, ids);
      if (!speaking && queue.length) run();
    },
  };
}
