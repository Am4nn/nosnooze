// The sleep test is judged from Windows' own System log rather than the page's clock, which can't tell a short wake by a
// bumped mouse from no sleep at all, nor the test's timer from another app's. Kernel-Power 42 is logged as the laptop goes
// to sleep, and Power-Troubleshooter 1 once it is back, with when and by what it woke.
const ENTERED_SLEEP = 42;
const WOKE = 1;
// Asking for sleep starts it at once, though getting all the way there can take 15 s.
const SLEEP_START_MS = 60_000;
// The wake is logged seconds after the laptop is back, so one still missing this long after the timer never will be.
const WAKE_LOG_MS = 2 * 60_000;
// The firmware clock that fires the timer can be a moment ahead of Windows' own.
const TIMER_SLACK_MS = 5000;
const WAITING = { state: 'waiting' };

export const powerLogQuery = (since) =>
  `*[System[(Provider[@Name='Microsoft-Windows-Kernel-Power'] and EventID=${ENTERED_SLEEP}) or (Provider[@Name='Microsoft-Windows-Power-Troubleshooter'] and EventID=${WOKE})][TimeCreated[@SystemTime>='${since.toISOString()}']]]`;

// wevtutil prints each event as XML, oldest first; only its id, its time and its named data are needed.
export function parsePowerLog(xml) {
  return (xml.match(/<Event[\s>][\s\S]*?<\/Event>/g) ?? []).map((event) => ({
    id: Number(event.match(/<EventID[^>]*>(\d+)</)[1]),
    at: new Date(event.match(/<TimeCreated SystemTime='([^']+)'/)[1]),
    data: Object.fromEntries([...event.matchAll(/<Data Name='(\w+)'>([^<]*)<\/Data>/g)].map(([, name, value]) => [name, value])),
  }));
}

const clock = (date) => date.toTimeString().slice(0, 8);

function wakeSource({ WakeSourceType: type, WakeSourceText: text, WakeTimerOwner: owner }) {
  if (owner) return { timer: owner.split('\\').at(-1) };
  if (text) return { device: /usb/i.test(text) ? 'a USB device' : text };
  return type === '1' ? { device: 'the power button' } : {};
}

// Null when the log can't say, which leaves the verdict to the page's clock.
export function sleepTestResult(events, { startedAt, taskAt }, now) {
  const fail = (detail) => ({ state: 'fail', detail });
  const sleep = events.find((event) => event.id === ENTERED_SLEEP);
  if (!sleep) return now - startedAt < SLEEP_START_MS ? WAITING : fail("Didn't sleep");
  const wake = events.find((event) => event.id === WOKE && event.at > sleep.at);
  if (!wake) return now - taskAt < WAKE_LOG_MS ? WAITING : null;
  const wokeAt = new Date(wake.data.WakeTime);
  const { timer, device } = wakeSource(wake.data);
  const early = wokeAt < taskAt - TIMER_SLACK_MS;
  if (!early && !device) return { state: 'pass', detail: `Slept ${clock(sleep.at)}, woke ${clock(wokeAt)} by its timer` };
  if (!early) return fail(`Didn't wake by its timer · woke ${clock(wokeAt)} from ${device}`);
  const after = `Woke after ${Math.round((wokeAt - sleep.at) / 1000)} s`;
  if (timer) return fail(`${after} from ${timer}'s timer, not the test's · try again with it closed`);
  return fail(`${after}${device ? ` from ${device}` : ''}, not the timer · try again without touching anything`);
}
