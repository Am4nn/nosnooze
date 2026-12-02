// Rows of Test tonight. Server rows come from GET /api/checks; the rest run in the page. A failed row shows its fix
// line, except where the server's own detail already says what to do.
export const CHECKS = [
  { id: 'nextAlarm', server: true, name: 'Next alarm', icon: 'cal', idle: 'One within the next 7 days', fix: 'Turn a day on in Settings, or set Tomorrow.' },
  { id: 'ringTask', server: true, name: 'Wake task', icon: 'task', idle: 'Scheduled to wake the laptop', fix: 'Press Save in Settings to register it again.' },
  { id: 'wakeTimers', server: true, name: 'Wake timers', icon: 'clock', idle: 'Allowed in the power plan' },
  { id: 'signIn', server: true, name: 'Sign-in after sleep', icon: 'unlock', idle: 'Off, so the camera starts at once' },
  { id: 'lid', server: true, name: 'Lid closed', icon: 'laptop', idle: 'Keeps running when plugged in' },
  { id: 'songs', server: true, name: 'Songs', icon: 'music', idle: 'At least one mp3', fix: 'Put mp3 files in the songs folder, then retest.' },
  { id: 'volume', server: true, name: 'Volume and device', icon: 'vol', idle: 'Not muted, above 0%', fix: 'Unmute it and turn it up, then retest.' },
  { id: 'vision', server: true, name: 'Vision model', icon: 'chip', idle: 'Checks that the bed is made', fix: 'Optional: set up Ollama and the model, then retest.' },
  { id: 'room', server: true, name: 'Room map', icon: 'door', idle: 'Bed found, washroom door set', fix: 'Open Camera setup with the light on, then retest.' },
  { id: 'cameraPermission', name: 'Camera permission', icon: 'lock', idle: 'Allowed without asking', fix: "Allow the camera in Chrome's site settings, then retest." },
  { id: 'cameraSees', name: 'Camera sees you', icon: 'eye', idle: 'Stand in view with a light on', fix: 'Turn a light on and stand in view. Camera setup shows what it sees.', action: 'Run' },
  { id: 'sound', name: 'Sound test', icon: 'vol', idle: 'Plays 3 s at alarm volume', fix: 'Turn the speakers on and wait for the chime, then retest.', action: 'Play' },
  { id: 'lamp', name: 'Lamp test', icon: 'lamp', idle: 'Comes back on by itself after a power cut', fix: "Set the lamp's own switch to on, then retest.", action: 'Switch off and on' },
  { id: 'sleep', name: 'Sleep test', icon: 'sleep', idle: 'Sleeps the laptop 2 min, then wakes it', fix: 'Retest. If it stays awake, check the power plan.', action: 'Run' },
];

// A row waiting for their answer counts as still checking.
export function summarize(states) {
  const count = (...wanted) => states.filter((s) => wanted.includes(s)).length;
  return { pass: count('pass'), fail: count('fail'), run: count('run', 'ask'), todo: count('todo') };
}
