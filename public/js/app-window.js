// Shared by the Settings, Test tonight and Camera setup windows.
// The app exits some minutes after its windows stop beating, so the beat starts on import, before anything that can fail.
const UI_BEAT_MS = 10_000;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const beat = () => fetch('/api/ui/heartbeat', { method: 'POST', headers: JSON_HEADERS, body: '{}' }).catch(() => {});
beat();
setInterval(beat, UI_BEAT_MS);

// The server refuses any change without a JSON content type, so every call carries one.
// Keepalive lets a change made just before the window closes or navigates still reach the server.
export async function api(method, path, body) {
  const res = await fetch(path, { method, headers: JSON_HEADERS, body: body && JSON.stringify(body), keepalive: true });
  return { ok: res.ok, data: await res.json() };
}

export const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
