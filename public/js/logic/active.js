// A morning alarm that was passed still owns the laptop until its re-check has rung.
export const isActive = (session) => session?.phase === 'ringing' || (session?.phase === 'passed' && session.recheckDueAt !== undefined);

// A rehearsal and the re-check it schedules are practice: they leave the real alarm and every record alone.
export const isRehearsal = (session) => session?.kind === 'rehearsal' || session?.rehearsal === true;

// A rehearsal, and a morning that warms up first, start before they ring; every other session rings as it starts.
export const ringAt = (session) => session.ringsAt ?? session.startedAt;
