// Shared by the server, which arms the alarm, and Settings, which previews unsaved changes by the same rule.
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SCAN_DAYS = 8;
const pad = (n) => String(n).padStart(2, '0');

export const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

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
