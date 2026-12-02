// Shared by the app window's shell and pages.
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const isPlainObject = (value) => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));

// The server refuses any change without a JSON content type, so every call carries one. A plain object body is sent as
// JSON; any other body (JSON text, a Blob) goes as it is.
export const request = (path, options = {}) =>
  fetch(path, { ...options, headers: { ...JSON_HEADERS, ...options.headers }, body: isPlainObject(options.body) ? JSON.stringify(options.body) : options.body });

// Keepalive lets a change made just before the window closes or navigates still reach the server.
export async function api(method, path, body) {
  const res = await request(path, { method, body, keepalive: true });
  return { ok: res.ok, status: res.status, data: await res.json() };
}

export const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;

// Each page gets its own handle on the shell that goes dead once the page is left, so a late callback can never act for
// the page shown after it: its requests are refused and everything else does nothing.
export function pageContext(shell) {
  let open = true;
  const ctx = Object.fromEntries(Object.entries(shell).map(([name, method]) => [name, (...args) => (open ? method(...args) : undefined)]));
  ctx.api = (...args) => (open ? shell.api(...args) : Promise.reject(new Error('The page was left')));
  return { ctx, close: () => (open = false) };
}
