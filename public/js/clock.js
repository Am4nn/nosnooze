// Two looks at the clock this far apart, when they are taken every second, mean the laptop was asleep in between.
const SLEEP_GAP_MS = 20_000;
const SLEEP_WAIT_MS = 4 * 60_000;
const pad = (n) => String(n).padStart(2, '0');

export const hhmm = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
// Fixed names, so the server's Node and the pages' Chrome always print the same date.
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayDate = (date) => `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
export const humanDate = (date) => `${dayDate(date)}, ${hhmm(date)}`;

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
