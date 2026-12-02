import { LATE_GRACE_MS } from './arming.js';
import { WAKE_LEAD_MS } from './schedule.js';
import { isActive } from '../public/js/logic/active.js';

// Browsers throttle timers in a hidden window to about one a minute, so a page that is still open can go this long between beats.
const UI_IDLE_MS = 5 * 60_000;
const STARTUP_GRACE_MS = 60_000;
// An alarm page that is still open should find the server to show how the session ended.
const SESSION_END_GRACE_MS = 60_000;
// The scheduled wake can land on either side of its nominal time, and an instance that is already running must not leave just as it does.
const WAKE_MARGIN_MS = 60_000;

// From shortly before the wake task fires until the late window has passed, an alarm is about to ring or is ringing late.
export function awaitsAlarm(armed, now) {
  if (!armed?.at) return false;
  const at = new Date(armed.at).getTime();
  return now >= at - WAKE_LEAD_MS - WAKE_MARGIN_MS && now < at + LATE_GRACE_MS;
}

// The app exists only to ring the alarm or to serve an open page, so it leaves once neither needs it.
export function shouldExit({ session, armed, now, lastUiBeatAt, startedAt }) {
  if (isActive(session) || awaitsAlarm(armed, now)) return false;
  if (session?.endedAt && now - new Date(session.endedAt) < SESSION_END_GRACE_MS) return false;
  if (lastUiBeatAt && now - lastUiBeatAt < UI_IDLE_MS) return false;
  return now - startedAt >= STARTUP_GRACE_MS;
}
