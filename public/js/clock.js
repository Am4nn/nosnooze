const DAY_MS = 86_400_000;
// Two looks at the clock this far apart, when they are taken every second, mean the laptop was asleep in between.
const SLEEP_GAP_MS = 20_000;
const SLEEP_WAIT_MS = 4 * 60_000;
const pad = (n) => String(n).padStart(2, '0');

export const hhmm = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

// Forgiving about how a time is typed ("630", "6.30"), strict about what it means.
export function parseTime(text) {
  const match = text.trim().match(/^(\d{1,2})[:.]?(\d{2})$/);
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  return hours < 24 && minutes < 60 ? `${pad(hours)}:${pad(minutes)}` : null;
}

// The sleep test cannot see the sleep itself, only the hole it leaves in wall-clock time; the first look is taken before asking for it.
export function sleepVerdict(startedAt, lastLookAt, now) {
  if (now - lastLookAt > SLEEP_GAP_MS) return 'slept';
  return now - startedAt > SLEEP_WAIT_MS ? 'awake' : 'waiting';
}

// The reminder that counts is the last one before the ring, i.e. tonight's for tomorrow's alarm.
export function tonightMarks(now, ringAt, reminderTime) {
  if (!ringAt) return [];
  const [hours, minutes] = reminderTime.split(':').map(Number);
  const reminder = new Date(ringAt.getFullYear(), ringAt.getMonth(), ringAt.getDate(), hours, minutes);
  if (reminder >= ringAt) reminder.setDate(reminder.getDate() - 1);
  const ringDay = ringAt - now > DAY_MS ? `${ringAt.toLocaleDateString('en-GB', { weekday: 'short' })} ` : '';
  return [
    { kind: 'now', name: 'Now', time: hhmm(now) },
    ...(reminder > now ? [{ kind: 'reminder', name: 'Reminder', time: hhmm(reminder) }] : []),
    { kind: 'ring', name: 'Ring', time: ringDay + hhmm(ringAt) },
    { kind: 'recheck', name: 'Re-check', time: '+30 min' },
  ];
}
