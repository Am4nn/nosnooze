const MINUTE = 60_000;
const RECHECK_DELAY = 30 * MINUTE;
const RECHECK_GIVE_UP = 10 * MINUTE;

export function startSession(kind, now) {
  return { kind, phase: 'ringing', startedAt: now.toISOString() };
}

// A re-check is over ten minutes after it was due to start, whether it rang through them or the laptop was off.
const recheckOver = (from, now) => now - new Date(from) >= RECHECK_GIVE_UP;

// The morning alarm has no give-up: only the re-check is allowed to fall silent, and one missed while the laptop was
// off never rings late.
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
    if (session.kind === 'morning') passed.recheckDueAt = new Date(now.getTime() + RECHECK_DELAY).toISOString();
    else passed.endedAt = passed.passedAt;
    return passed;
  }
  return session.kind === 'recheck' && recheckOver(session.startedAt, now) ? ended('gaveUp') : session;
}

export function dueRecheck(session, now) {
  return session.phase === 'passed' && session.recheckDueAt !== undefined && now >= new Date(session.recheckDueAt) && !recheckOver(session.recheckDueAt, now);
}
