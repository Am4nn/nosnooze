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

// The alarm screen opens on the profile this window holds, and the server waits for the window to be gone first. So a start
// the server took closes the window once the answer is in; a refused or failed one leaves it open to say why.
export async function startAlarm(path, body, closeWindow) {
  const answer = await api('POST', path, body);
  if (answer.ok) closeWindow();
  return answer;
}

export const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
// A "?" that shows its tip on hover or focus; `place` opens it upward ("up") or leftward ("end") near an edge.
export const hint = (text, place = '') => `<span class="hint" tabindex="0">${icon('q')}<span class="vh">${text}</span><span class="tip ${place}" aria-hidden="true">${text}</span></span>`;

// A page's own stylesheet is added once. Every later mount gets the same answer, so a sheet that already loaded, or
// failed to, never keeps the page waiting.
const sheets = new Map();
export function loadStyles(href) {
  if (!sheets.has(href)) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    sheets.set(href, new Promise((resolve) => ['load', 'error'].forEach((type) => link.addEventListener(type, resolve, { once: true }))));
    document.head.append(link);
  }
  return sheets.get(href);
}

// Each page gets its own handle on the shell that goes dead once the page is left, so a late callback can never act for
// the page shown after it: its requests are refused and everything else does nothing.
export function pageContext(shell) {
  let open = true;
  const ctx = Object.fromEntries(Object.entries(shell).map(([name, method]) => [name, (...args) => (open ? method(...args) : undefined)]));
  ctx.api = (...args) => (open ? shell.api(...args) : Promise.reject(new Error('The page was left')));
  return { ctx, close: () => (open = false) };
}
