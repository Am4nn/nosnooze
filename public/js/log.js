// A page's lines in the laptop's log, so a morning or a test can be gone over afterwards: short fields, never a picture,
// a body's points, a name or a song. A line that can't be sent is dropped, so logging never gets in the page's way.
const MAX_ERROR_TEXT = 500;

function send(level, area, event, fields) {
  fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level, area, event, fields }), keepalive: true }).catch(() => {});
}

export const pageLog = (area) => ({
  info: (event, fields) => send('info', area, event, fields),
  warn: (event, fields) => send('warn', area, event, fields),
  error: (event, fields) => send('error', area, event, fields),
});

// Whatever goes wrong in the window is logged too, cut short enough for the server to take.
export function logErrors(log) {
  addEventListener('error', (event) => log.error('error', { message: String(event.message).slice(0, MAX_ERROR_TEXT), file: event.filename, line: event.lineno }));
  addEventListener('unhandledrejection', (event) => log.error('unhandled rejection', { reason: String(event.reason?.message ?? event.reason).slice(0, MAX_ERROR_TEXT) }));
}
