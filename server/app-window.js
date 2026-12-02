// The server reaches the app window only through its heartbeat: the tray, or the end of a session that sent the user to the
// alarm screen, leaves the page to show and a line to say, and the window picks them up with its next beat. The two are
// independent: a page asked for never drops a notice, and a notice never drops a page asked for.
const NOTHING = { route: null, notice: null };

export function createAppWindow({ open, now = () => new Date() }) {
  let asked = NOTHING;
  let lastBeatAt = 0;
  let reopen = false;
  return {
    ask: (route) => (asked = { ...asked, route }),
    beat() {
      lastBeatAt = now().getTime();
      const reply = asked;
      asked = NOTHING;
      return reply;
    },
    // Starting the session closed every window on the alarm's profile, so one that has beaten since was opened again by hand.
    sessionEnded(startedAt, notice) {
      asked = { route: asked.route ?? 'settings', notice };
      reopen = lastBeatAt < Date.parse(startedAt);
    },
    // Opened from the tick, so a quit that ended the session is gone before a window could open on it. Opening closes the
    // alarm's profile first, so it is skipped for good while an alarm has that profile or is about to; the notice then
    // waits for a window opened by hand.
    async tick(alarmNeedsProfile) {
      if (!reopen) return;
      reopen = false;
      if (!alarmNeedsProfile()) await open();
    },
  };
}
