// A morning alarm that was passed still owns the laptop until its re-check has rung.
export const isActive = (session) => session?.phase === 'ringing' || (session?.phase === 'passed' && session.recheckDueAt !== undefined);
