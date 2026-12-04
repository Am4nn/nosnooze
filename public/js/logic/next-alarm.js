// Shared by the server, which arms the alarm, and Settings, which previews unsaved changes by the same rule.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SCAN_DAYS = 8;
const SLEEP_TARGET_MS = 8 * 60 * 60_000;
const WIND_DOWN_MS = 15 * 60_000;
const pad = (n) => String(n).padStart(2, '0');

export const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export function bedtimeFor(alarmAt) {
  const at = new Date(alarmAt.getTime() - SLEEP_TARGET_MS - WIND_DOWN_MS);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

// With no alarm to come there is nothing to keep the laptop on for, so there is no reminder either.
export function reminderFor(settings, nextAt) {
  if (!nextAt) return null;
  return settings.extras.bedtime ? bedtimeFor(nextAt) : settings.reminderTime;
}

// The morning Settings shows as the coming one and changes once: today while today's ring is still to come, or until noon
// on a day with no ring; tomorrow after that. Today's one-off, if there is one, is today's ring. One the server no longer
// arms, `armedAt` being on a later day, was already done, as by an early check-in.
export function comingMorning(settings, now, armedAt) {
  const today = dateKey(now);
  const ring = settings.override?.date === today ? settings.override.time : settings.weekdays[DAYS[now.getDay()]];
  const ahead = ring ? ring > `${pad(now.getHours())}:${pad(now.getMinutes())}` && (!armedAt || dateKey(armedAt) === today) : now.getHours() < 12;
  return ahead ? today : dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

export function nextAlarm(settings, now) {
  for (let offset = 0; offset < SCAN_DAYS; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const overridden = settings.override?.date === dateKey(day);
    const time = overridden ? settings.override.time : settings.weekdays[DAYS[day.getDay()]];
    if (!time) continue;
    const [hours, minutes] = time.split(':').map(Number);
    day.setHours(hours, minutes, 0, 0);
    if (day > now) return day;
  }
  return null;
}
