// The server reaches the app window only through its heartbeat: the tray, or the end of a session that sent the user to the
// alarm screen, leaves the page to show and a line to say, and the window picks them up with its next beat. The two are
// independent: a page asked for never drops a notice, and a notice never drops a page asked for. The alarm also asks the
// window to close, since it needs the profile the window holds; that ask lasts only until the profile is free.
const NOTHING = { route: null, notice: null, close: false };
// A window in front beats every 10 s; a hidden one about once a minute, as Chrome slows a hidden page's timers. Either then
// takes a moment to close.
const BEAT_EVERY_MS = { shown: 10_000, hidden: 60_000 };
const CLOSING_MS = 5000;
// Enough for a window to load its page and send its first beat.
const LOADING_MS = 10_000;

export function createAppWindow({ open, now = () => new Date() }) {
  let asked = NOTHING;
  // The last beat that was not told to close: a window told to is on its way out.
  let lastBeat = { at: 0, hidden: false };
  let closeAskedAt = 0;
  let reopen = false;
  // When this opened the window, until the window's first beat.
  let openedAt = null;
  return {
    ask: (route) => (asked = { ...asked, route }),
    // Says how long the window may need to hear the ask and close: until its next beat is due, or nothing if it is gone. A
    // hidden window's last beat can be from before the laptop slept, so it always gets a whole beat; the wait only matters
    // while a browser is still on the profile.
    askClose(close) {
      asked = { ...asked, close };
      if (!close) return 0;
      closeAskedAt = now().getTime();
      if (lastBeat.hidden) return BEAT_EVERY_MS.hidden + CLOSING_MS;
      return Math.max(0, lastBeat.at + BEAT_EVERY_MS.shown + CLOSING_MS - closeAskedAt);
    },
    beat(hidden = false) {
      openedAt = null;
      const reply = asked;
      asked = NOTHING;
      if (!reply.close) lastBeat = { at: now().getTime(), hidden };
      return reply;
    },
    // The session's page asked every window on the alarm's profile to close, so one that has beaten since was opened again
    // by hand.
    sessionEnded(notice) {
      asked = { ...asked, route: asked.route ?? 'settings', notice };
      reopen = lastBeat.at < closeAskedAt;
    },
    // Opened from the tick, so a quit that ended the session is gone before a window could open on it. Opening closes the
    // alarm's profile first, so it is skipped for good while an alarm has that profile or is about to; the notice then
    // waits for a window opened by hand.
    async tick(alarmNeedsProfile) {
      if (!reopen) return;
      reopen = false;
      if (alarmNeedsProfile()) return;
      openedAt = now().getTime();
      await open();
    },
    // A window still loading its page when the server stops is left on an error page, which never beats or closes itself.
    loading: () => openedAt !== null && now().getTime() - openedAt < LOADING_MS,
  };
}
