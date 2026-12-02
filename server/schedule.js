const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCAN_DAYS = 8;
const MAX_NAME_LENGTH = 40;
// The wake task fires this long before the alarm so the laptop is awake and the server is up in time.
export const WAKE_LEAD_MS = 2 * 60_000;

export function defaultSettings() {
  return {
    weekdays: Object.fromEntries(WEEK_ORDER.map((day) => [day, '06:30'])),
    override: null,
    reminderTime: '23:30',
    cameraMatch: 'C270',
    visionModel: 'qwen2.5vl:3b',
    lampPort: null,
    name: '',
  };
}

function localDateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function nextAlarm(settings, now) {
  for (let offset = 0; offset < SCAN_DAYS; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const overridden = settings.override?.date === localDateKey(day);
    const time = overridden ? settings.override.time : settings.weekdays[DAYS[day.getDay()]];
    if (!time) continue;
    const [hours, minutes] = time.split(':').map(Number);
    day.setHours(hours, minutes, 0, 0);
    if (day > now) return day;
  }
  return null;
}

const isTime = (v) => typeof v === 'string' && TIME.test(v);

function isRealDate(v) {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d;
}

function problem(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return 'settings must be an object';
  const expected = Object.keys(defaultSettings());
  const keys = Object.keys(input);
  if (keys.length !== expected.length || keys.some((k) => !expected.includes(k))) return 'unexpected or missing settings keys';

  const { weekdays, override } = input;
  if (weekdays === null || typeof weekdays !== 'object') return 'weekdays must be an object';
  const dayKeys = Object.keys(weekdays);
  if (dayKeys.length !== 7 || dayKeys.some((k) => !WEEK_ORDER.includes(k))) return 'weekdays must be mon..sun';
  if (!dayKeys.every((k) => weekdays[k] === null || isTime(weekdays[k]))) return 'weekday times must be HH:MM or null';

  if (override !== null) {
    if (typeof override !== 'object' || !isRealDate(override.date)) return 'override date must be YYYY-MM-DD';
    if (override.time !== null && !isTime(override.time)) return 'override time must be HH:MM or null';
    if (Object.keys(override).length !== 2) return 'unexpected override keys';
  }
  if (!isTime(input.reminderTime)) return 'reminderTime must be HH:MM';
  if (typeof input.cameraMatch !== 'string') return 'cameraMatch must be a string';
  if (typeof input.visionModel !== 'string') return 'visionModel must be a string';
  if (input.lampPort !== null && typeof input.lampPort !== 'string') return 'lampPort must be a string or null';
  if (typeof input.name !== 'string' || input.name.length > MAX_NAME_LENGTH) return `name must be text of at most ${MAX_NAME_LENGTH} characters`;
  return null;
}

export function validateSettings(input) {
  const error = problem(input);
  return error ? { ok: false, error } : { ok: true, value: input };
}
