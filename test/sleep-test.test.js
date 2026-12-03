import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePowerLog, powerLogQuery, sleepTestResult } from '../server/sleep-test.js';

const at = (h, m, s, ms = 0) => new Date(2026, 11, 3, h, m, s, ms);
// The shape wevtutil prints, trimmed to the parts that matter.
const event = (provider, id, time, data) => `<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='${provider}' Guid='{331c3b3a-2005-44c2-ac5e-77220c37d6b4}'/><EventID>${id}</EventID><Version>3</Version><TimeCreated SystemTime='${time.toISOString()}'/><EventRecordID>485397</EventRecordID><Channel>System</Channel></System><EventData>${Object.entries(data).map(([name, value]) => `<Data Name='${name}'>${value}</Data>`).join('')}</EventData></Event>`;
const slept = (time) => event('Microsoft-Windows-Kernel-Power', 42, time, { TargetState: 4, Reason: 4 });
const woke = (wokeAt, source) => event('Microsoft-Windows-Power-Troubleshooter', 1, new Date(wokeAt.getTime() + 600), { SleepTime: new Date(wokeAt.getTime() - 60_000).toISOString(), WakeTime: wokeAt.toISOString(), WakeTimerOwner: '', WakeTimerContext: '', ...source });
const USB = { WakeSourceType: 5, WakeSourceText: 'USB Composite Device' };
const POWER_BUTTON = { WakeSourceType: 1, WakeSourceText: '' };
const UNKNOWN = { WakeSourceType: 0, WakeSourceText: '' };
const FING = { WakeSourceType: 8, WakeSourceText: 'generic', WakeTimerOwner: String.raw`\Device\HarddiskVolume3\Program Files\Fing\extraResources\fingagent.exe`, WakeTimerContext: 'Fing.Agent' };
const TASK = { WakeSourceType: 8, WakeSourceText: 'generic', WakeTimerOwner: String.raw`\Device\HarddiskVolume3\Windows\System32\svchost.exe (SystemEventsBroker)`, WakeTimerContext: 'SystemEventsBroker' };

const run = { startedAt: at(19, 16, 2), taskAt: at(19, 18, 0) };
const judge = (log, now = at(19, 19, 0), test = run) => sleepTestResult(parsePowerLog(log), test, now);

test('a wake by its own timer passes, with when it slept and woke', () => {
  assert.deepEqual(judge(slept(at(19, 16, 18, 958)) + woke(at(19, 18, 1, 200), TASK)), { state: 'pass', detail: 'Slept 19:16:18, woke 19:18:01 by its timer' });
  assert.deepEqual(judge(slept(at(19, 16, 18)) + woke(at(19, 18, 3), UNKNOWN)).state, 'pass');
});

test('a mouse or keyboard waking it before its timer fails, and says to keep hands off', () => {
  const first = { startedAt: at(19, 15, 21), taskAt: at(19, 17, 0) };
  assert.deepEqual(judge(slept(at(19, 15, 23, 708)) + woke(at(19, 15, 31, 216), USB), at(19, 15, 40), first), {
    state: 'fail',
    detail: 'Woke after 8 s from a USB device, not the timer · try again without touching anything',
  });
  assert.equal(judge(slept(at(19, 16, 18)) + woke(at(19, 16, 48), UNKNOWN)).detail, 'Woke after 30 s, not the timer · try again without touching anything');
});

test("another app's wake timer going off first fails, and names the app", () => {
  assert.deepEqual(judge(slept(at(19, 16, 18, 958)) + woke(at(19, 17, 22, 189), FING)), {
    state: 'fail',
    detail: "Woke after 63 s from fingagent.exe's timer, not the test's · try again with it closed",
  });
});

test('a laptop its timer left asleep, woken by hand later, fails', () => {
  assert.deepEqual(judge(slept(at(19, 16, 18)) + woke(at(19, 21, 5), POWER_BUTTON), at(19, 21, 30)), { state: 'fail', detail: "Didn't wake by its timer · woke 19:21:05 from the power button" });
});

test("no sleep in the log is still to come for a minute after the start, then didn't happen", () => {
  assert.deepEqual(judge('', at(19, 16, 50)), { state: 'waiting' });
  assert.deepEqual(judge('', at(19, 17, 2)), { state: 'fail', detail: "Didn't sleep" });
});

test("a wake Windows hasn't logged yet is waited for until two minutes past the timer, then left to the clock", () => {
  assert.deepEqual(judge(slept(at(19, 16, 18)), at(19, 18, 5)), { state: 'waiting' });
  assert.equal(judge(slept(at(19, 16, 18)), at(19, 20, 0)), null);
});

test('a wake logged for an earlier sleep is not taken for this one', () => {
  const log = woke(at(19, 16, 5), USB) + slept(at(19, 16, 18)) + woke(at(19, 18, 1), TASK);
  assert.equal(judge(log).state, 'pass');
});

test('nothing printed is no events, and the query asks only for sleeps and wakes since the start', () => {
  assert.deepEqual(parsePowerLog(''), []);
  const query = powerLogQuery(new Date('2026-12-03T13:46:02.000Z'));
  assert.match(query, /Microsoft-Windows-Kernel-Power'\] and EventID=42/);
  assert.match(query, /Microsoft-Windows-Power-Troubleshooter'\] and EventID=1\)/);
  assert.match(query, /TimeCreated\[@SystemTime>='2026-12-03T13:46:02.000Z'\]/);
});
