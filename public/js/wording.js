// How the app window words times and changes, in one place so every page says them the same way.
import { dayDate, hhmm, humanDate } from './clock.js';
import { dateKey } from './logic/next-alarm.js';

const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;
const RECHECK_MS = 30 * MIN_MS;
const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const EXTRAS = { plan: 'Plan when you stand', bedtime: 'Bedtime from wake time', squats: 'Squats task', selfie: 'Morning selfie', voice: 'Voice guide' };

// Rounded up, so a countdown never says less time than is left.
export function duration(ms) {
  const minutes = Math.max(1, Math.ceil(ms / MIN_MS));
  const [days, hours, rest] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  const parts = days ? [`${days} day${days > 1 ? 's' : ''}`, hours && `${hours} h`] : [hours && `${hours} h`, rest && `${rest} min`];
  return parts.filter(Boolean).join(' ');
}

// A one-off is made for the coming morning only, which is "today" once midnight has passed.
function overrideWord(override, now) {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { [dateKey(now)]: 'today', [dateKey(tomorrow)]: 'tomorrow' }[override?.date];
}

// The line under the next alarm. The time is already above it, so it never says it again.
export function alarmLine(next, override, now) {
  if (!next) return ['No alarm set', 'switch on a day'];
  const word = overrideWord(override, now);
  const note = word && (override.time === null ? `${word} skipped` : override.date === dateKey(next) && `just ${word}`);
  return [dayDate(next), note, `in ${duration(next - now)}`].filter(Boolean);
}

// The coming night only: an alarm more than a day away leaves no ring on it.
export function tonight(next, now) {
  if (!next || next - now > DAY_MS) return null;
  return { ring: hhmm(next), recheck: hhmm(new Date(next.getTime() + RECHECK_MS)) };
}

// The plan shows on the next ring's morning, whichever day that is.
export function planLabel(next, now) {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = { [dateKey(now)]: 'Today', [dateKey(tomorrow)]: 'Tomorrow' }[next && dateKey(next)];
  return day ? `${day}'s plan` : "Next morning's plan";
}

export function describeChanges(saved, draft, word) {
  const changes = Object.entries(DAY_NAMES).flatMap(([day, name]) => {
    const [was, now] = [saved.weekdays[day], draft.weekdays[day]];
    if (was === now) return [];
    return [was === null ? `${name} on` : now === null ? `${name} off` : `${name} ${now}`];
  });
  if (JSON.stringify(saved.override) !== JSON.stringify(draft.override)) {
    changes.push(`${word} ${!draft.override ? 'usual' : draft.override.time ?? 'skipped'}`);
  }
  if (saved.reminderTime !== draft.reminderTime) changes.push(`reminder ${draft.reminderTime}`);
  if (saved.cameraMatch !== draft.cameraMatch) changes.push('camera');
  if (saved.lampPort !== draft.lampPort) changes.push(draft.lampPort ? `lamp ${draft.lampPort}` : 'no lamp');
  if (saved.name !== draft.name) changes.push('your name');
  if (saved.plan !== draft.plan) changes.push('your plan');
  if (saved.alarmVolume !== draft.alarmVolume) changes.push(`alarm volume ${Math.round(draft.alarmVolume * 100)}%`);
  if (saved.riseSeconds !== draft.riseSeconds) changes.push(`climb ${draft.riseSeconds} s`);
  if (saved.washroomMinutes !== draft.washroomMinutes) changes.push(`washroom ${draft.washroomMinutes} min`);
  if (saved.recordCamera !== draft.recordCamera) changes.push(`recording ${draft.recordCamera ? 'on' : 'off'}`);
  for (const [key, label] of Object.entries(EXTRAS)) {
    if (saved.extras[key] !== draft.extras[key]) changes.push(`${label} ${draft.extras[key] ? 'on' : 'off'}`);
  }
  return changes;
}

export const runWhen = (at, now) => (dateKey(at) === dateKey(now) ? `today ${hhmm(at)}` : humanDate(at));
