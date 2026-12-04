export { nextAlarm } from '../public/js/logic/next-alarm.js';

const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NAME_LENGTH = 40;
export const MAX_PLAN_LENGTH = 120;
const MIN_ALARM_VOLUME = 0.2;
const MAX_RISE_SECONDS = 300;
const MIN_WASHROOM_MINUTES = 10;
const MAX_WASHROOM_MINUTES = 90;
const EXTRAS = ['plan', 'bedtime', 'squats', 'selfie', 'voice'];
// The morning starts this long before its alarm time, so the camera and its models are up and steady by the ring, and a
// camera or page that fails as it opens has time to come back.
export const WARM_UP_MS = 4 * 60_000;
// The wake task fires this long before the alarm, so the laptop is awake and the server is up before the warm-up, and the
// vision model loads a minute ahead of the page's camera models rather than with them.
export const WAKE_LEAD_MS = 5 * 60_000;

export function defaultSettings() {
  return {
    weekdays: Object.fromEntries(WEEK_ORDER.map((day) => [day, '06:30'])),
    override: null,
    reminderTime: '23:30',
    cameraMatch: 'C270',
    visionModel: 'qwen2.5vl:3b',
    lampPort: null,
    name: '',
    // Each morning extra is opt-in, so none turns on by itself.
    extras: Object.fromEntries(EXTRAS.map((key) => [key, false])),
    plan: '',
    alarmVolume: 1,
    riseSeconds: 60,
    // How long the song stays quiet while they are away on the washroom step.
    washroomMinutes: 40,
    // Each alarm's camera video and keypoints are kept on this laptop for two weeks, to tune the tracking on.
    recordCamera: true,
  };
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

  const { extras } = input;
  if (extras === null || typeof extras !== 'object') return 'extras must be an object';
  const extraKeys = Object.keys(extras);
  if (extraKeys.length !== EXTRAS.length || extraKeys.some((k) => !EXTRAS.includes(k))) return `extras must be ${EXTRAS.join(', ')}`;
  if (!EXTRAS.every((k) => typeof extras[k] === 'boolean')) return 'extras must be true or false';
  if (typeof input.plan !== 'string' || input.plan.length > MAX_PLAN_LENGTH) return `plan must be text of at most ${MAX_PLAN_LENGTH} characters`;
  if (typeof input.alarmVolume !== 'number' || !(input.alarmVolume >= MIN_ALARM_VOLUME && input.alarmVolume <= 1)) return `alarmVolume must be a number from ${MIN_ALARM_VOLUME} to 1`;
  if (!Number.isInteger(input.riseSeconds) || input.riseSeconds < 0 || input.riseSeconds > MAX_RISE_SECONDS) return `riseSeconds must be a whole number from 0 to ${MAX_RISE_SECONDS}`;
  const { washroomMinutes } = input;
  if (!Number.isInteger(washroomMinutes) || washroomMinutes < MIN_WASHROOM_MINUTES || washroomMinutes > MAX_WASHROOM_MINUTES) return `washroomMinutes must be a whole number from ${MIN_WASHROOM_MINUTES} to ${MAX_WASHROOM_MINUTES}`;
  if (typeof input.recordCamera !== 'boolean') return 'recordCamera must be true or false';
  return null;
}

export function validateSettings(input) {
  const error = problem(input);
  return error ? { ok: false, error } : { ok: true, value: input };
}
