// What the mornings add up to, shared by the server, which marks each morning good or not, and the Stats page.
import { dateKey } from './next-alarm.js';

export const GOOD_UP_MS = 10 * 60_000;

export const isGoodMorning = (record) => record.upAt !== null && record.doneAt !== null && Date.parse(record.upAt) - Date.parse(record.ringAt) <= GOOD_UP_MS;

// Only mornings up to today count: one dated later was written while the clock was set wrong.
const upTo = (records, today) => records.filter((record) => record.date <= today);

// A day without a record (no alarm, skipped, the laptop off) is simply not in the list, so it neither counts nor breaks it.
export function streaks(records, today) {
  let current = 0;
  let best = 0;
  for (const record of upTo(records, today).sort((a, b) => a.date.localeCompare(b.date))) {
    current = record.good ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { current, best };
}

// The first date of the `days` that end on `last`.
function firstOf(days, last) {
  const [year, month, day] = last.split('-').map(Number);
  return dateKey(new Date(year, month - 1, day - (days - 1)));
}

export function recent(records, today, days = 14) {
  const from = firstOf(days, today);
  const shown = upTo(records, today).filter((record) => record.date >= from);
  return { good: shown.filter((record) => record.good).length, total: shown.length };
}

// Photos come oldest first. A range ends on the newest photo, not today, so a month without selfies never empties it.
export function framesFor(photos, days) {
  if (!photos.length || days === Infinity) return photos;
  const from = firstOf(days, photos.at(-1).date);
  return photos.filter((photo) => photo.date >= from);
}

export const videoName = (frames) => `nosnooze-timelapse-${frames[0].date}-${frames.at(-1).date}.webm`;
