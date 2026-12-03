import { hhmm } from '../public/js/clock.js';
import { isActive, isRehearsal } from '../public/js/logic/active.js';

const MINUTE = 60_000;
const RECHECK_DELAY = 30 * MINUTE;
// A rehearsal shows the re-check too, without making the user wait half an hour for it.
const REHEARSAL_RECHECK_DELAY = MINUTE;
const RECHECK_GIVE_UP = 10 * MINUTE;

// `details` is what a kind carries beyond the basics, such as the alarm time an early check-in stands in for.
export function startSession(kind, now, details) {
  return { kind, phase: 'ringing', startedAt: now.toISOString(), ...details };
}

// A re-check is over ten minutes after it was due to start, whether it rang through them or the laptop was off.
const recheckOver = (from, now) => now - new Date(from) >= RECHECK_GIVE_UP;

// The morning alarm has no give-up: only the re-check is allowed to fall silent, and one missed while the laptop was
// off never rings late. Every other kind runs the morning routine and is checked again the same way.
export function reduce(session, event, now) {
  const ended = (phase) => ({ ...session, phase, endedAt: now.toISOString() });
  if (session.phase === 'passed') {
    // Stopping while a re-check is pending cancels it.
    if (event.type === 'stop') return ended('stopped');
    return event.type === 'tick' && session.recheckDueAt !== undefined && recheckOver(session.recheckDueAt, now) ? ended('gaveUp') : session;
  }
  if (session.phase !== 'ringing') return session;
  if (event.type === 'stop') return ended('stopped');
  if (event.type === 'pass') {
    const passed = { ...session, phase: 'passed', passedAt: now.toISOString() };
    const delay = session.kind === 'rehearsal' ? REHEARSAL_RECHECK_DELAY : RECHECK_DELAY;
    if (session.kind !== 'recheck') {
      passed.recheckDueAt = new Date(now.getTime() + delay).toISOString();
      // Kept for the morning's record: when they first stood, how long each task took, and the plan it used.
      Object.assign(passed, { upAt: event.upAt ?? null, tasks: event.tasks ?? [], plan: event.plan ?? '' });
    } else passed.endedAt = passed.passedAt;
    return passed;
  }
  return session.kind === 'recheck' && recheckOver(session.startedAt, now) ? ended('gaveUp') : session;
}

export function dueRecheck(session, now) {
  return session.phase === 'passed' && session.recheckDueAt !== undefined && now >= new Date(session.recheckDueAt) && !recheckOver(session.recheckDueAt, now);
}

// Practice and the early check-in are started from the app window, which the alarm screen closes; once they are over the
// window comes back with one line on how it went. A rehearsal's own pass is not its end: its re-check follows a minute later.
export function endNotice(before, after) {
  if (isRehearsal(before)) return isActive(before) && !isActive(after) ? 'Rehearsal ended · nothing saved' : null;
  if (before.kind === 'early' && before.phase === 'ringing' && after.phase === 'passed') return `Morning done early · re-check at ${hhmm(new Date(after.recheckDueAt))}`;
  return null;
}
