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

export function recent(records, today, days = 14) {
  const [year, month, day] = today.split('-').map(Number);
  const from = dateKey(new Date(year, month - 1, day - (days - 1)));
  const shown = upTo(records, today).filter((record) => record.date >= from);
  return { good: shown.filter((record) => record.good).length, total: shown.length };
}
