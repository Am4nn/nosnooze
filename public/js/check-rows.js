// The volume check finds one of several problems, and each has its own fix.
const VOLUME_FIXES = [[/muted/i, 'Unmute it, then retest.'], [/ at 0%$/, 'Turn it up, then retest.']];

// Rows of Test tonight. Server rows come from GET /api/checks; the rest run in the page. A failed row shows its fix
// line, except where the server's own detail already says what to do, as a sleep test's "· try again …" does.
export const CHECKS = [
  { id: 'nextAlarm', server: true, name: 'Next alarm', idle: 'One within the next 7 days', fix: 'Turn a day on in Settings, or set Tomorrow.' },
  { id: 'ringTask', server: true, name: 'Wake task', idle: 'Scheduled to wake the laptop', fix: 'Press Save in Settings to register it again.' },
  { id: 'wakeTimers', server: true, name: 'Wake timers', idle: 'Allowed in the power plan' },
  { id: 'signIn', server: true, name: 'Sign-in after sleep', idle: 'Off, so the camera starts at once' },
  { id: 'lid', server: true, name: 'Lid closed', idle: 'Keeps running when plugged in' },
  { id: 'songs', server: true, name: 'Songs', idle: 'At least one song', fix: 'Put mp3, m4a, ogg or wav files in the songs folder, then retest.' },
  { id: 'volume', server: true, name: 'Volume and device', idle: 'Not muted, above 0%', fix: (detail) => VOLUME_FIXES.find(([found]) => found.test(detail))?.[1] ?? 'Turn the speakers on and check they are the default device, then retest.' },
  { id: 'vision', server: true, name: 'Vision model', idle: 'Checks that the bed is made', fix: 'Optional: set up Ollama and the model, then retest.' },
  { id: 'room', server: true, name: 'Room map', idle: 'Bed found, washroom door set', fix: 'Open Camera setup with the light on, then retest.' },
  { id: 'cameraPermission', name: 'Camera permission', idle: 'Allowed without asking', fix: "Allow the camera in Chrome's site settings, then retest." },
  { id: 'cameraSees', name: 'Camera sees you', idle: 'Stand in view with a light on', fix: 'Turn a light on and stand in view. Camera setup shows what it sees.', action: 'Run' },
  { id: 'sound', name: 'Sound test', idle: 'Plays 3 s at alarm volume', fix: 'Turn the speakers on and wait for the chime, then retest.', action: 'Play' },
  { id: 'lamp', name: 'Lamp test', idle: 'Comes back on by itself after a power cut', fix: "Set the lamp's own switch to on, then retest.", action: 'Switch off and on' },
  { id: 'screen', name: 'Screen comes back', idle: 'Turns on by itself when it rings', fix: 'Leave the screen on at night for now.', action: 'Run' },
  { id: 'sleep', name: 'Sleep test', idle: 'Sleeps the laptop 2 min, then wakes it', fix: (detail) => (/ · try again/.test(detail) ? null : 'Retest. If it fails again, check the power plan.'), action: 'Run' },
];

// Read by id in page order, so a run saved before a check existed still lines up, and a missing one counts as not run.
export const lastStates = (last) => CHECKS.map((check) => last?.results.find((r) => r.id === check.id)?.state ?? 'todo');

export function fixFor(id, detail) {
  const { fix } = CHECKS.find((check) => check.id === id);
  return typeof fix === 'function' ? fix(detail) : fix;
}

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export const fixLine = (detail, fix) => [`${capital(detail).replace(/\.$/, '')}.`, fix].filter(Boolean).join(' ');

// A row waiting for their answer counts as still checking.
export function summarize(states) {
  const count = (...wanted) => states.filter((s) => wanted.includes(s)).length;
  return { pass: count('pass'), fail: count('fail'), run: count('run', 'ask'), todo: count('todo') };
}
