import { log } from './log.js';
import { WAKE_LEAD_MS, WARM_UP_MS, defaultSettings, nextAlarm } from './schedule.js';
import { isActive } from '../public/js/logic/active.js';
import { reminderFor } from '../public/js/logic/next-alarm.js';

// With Plan when you stand on and none written yet, tonight's reminder asks for one.
const asksForPlan = (settings) => settings.extras.plan && !settings.plan;

// A laptop that was off for longer than this missed the alarm; ringing hours late would only be noise.
export const LATE_GRACE_MS = 2 * 60 * 60_000;
const EARLY_WINDOW_MS = 60 * 60_000;

// "I'm up" lets the user do the morning before the alarm, but only in the hour before it: from the alarm time on, the alarm
// itself owns the morning. Nothing may start while another session runs.
export function earlyRefusal(armed, session, now) {
  if (isActive(session)) return 'An alarm is already running.';
  if (!armed?.at) return 'No alarm is set.';
  const left = new Date(armed.at) - now;
  if (left <= 0) return 'The alarm is already due.';
  return left > EARLY_WINDOW_MS ? 'Only in the hour before the alarm.' : null;
}

// Close to the alarm a rehearsal could still be running when the real one is due, so none starts then.
const REHEARSAL_CLEARANCE_MS = 10 * 60_000;

export function rehearsalRefusal(armed, session, now) {
  if (isActive(session)) return 'An alarm is already running.';
  return armed?.at && new Date(armed.at) - now < REHEARSAL_CLEARANCE_MS ? 'The alarm rings in under 10 minutes.' : null;
}

// The server decides when the alarm rings; the scheduled task only wakes the laptop. From then until the alarm
// session takes over, the server itself keeps the laptop from falling back asleep.
export class Arming {
  #store;
  #alarm;
  #system;
  #vision;
  #clock;
  #holding = false;
  // Registrations run one at a time in the order asked, so an older one finishing late can never replace a newer one.
  #syncing = Promise.resolve();

  constructor({ store, alarm, system, vision, clock }) {
    this.#store = store;
    this.#alarm = alarm;
    this.#system = system;
    this.#vision = vision;
    this.#clock = clock;
  }

  // The armed time is saved before the task is registered, so a failed registration can be retried without losing the alarm.
  async rearm() {
    const { next, settings } = this.#arm();
    this.#updateHold(next);
    await this.#sync(next, settings);
  }

  async boot() {
    const armed = this.#store.readSafely('armed', null);
    if (!armed?.at) return this.rearm();
    await this.tick();
    if (this.#store.read('armed').at === armed.at) await this.#syncStored(armed.at);
  }

  // Stopping with the phrase before the alarm rings skips it, so the wake task cannot bring it back to ring late.
  async skip() {
    const armed = this.#store.readSafely('armed', null);
    if (!armed?.at) return;
    const { next, settings } = this.#arm(new Date(armed.at));
    this.#updateHold(next);
    await this.#sync(next, settings);
  }

  // The reminder's words follow the plan, so a morning that used its plan up registers tonight's reminder again.
  async refreshReminder() {
    const armed = this.#store.readSafely('armed', null);
    if (armed?.at) await this.#syncStored(armed.at);
  }

  async tick() {
    const armed = this.#store.readSafely('armed', null);
    if (!armed) return this.rearm();
    if (!armed.at) return;
    // An early check-in that passed was this alarm's morning, however its wait then ended, so the next one takes its place.
    const session = this.#alarm.current();
    if (session?.alarmAt === armed.at && session.passedAt) return this.skip();
    const at = new Date(armed.at);
    const late = this.#clock.now() - at;
    if (late < -WARM_UP_MS) return this.#updateHold(at);
    // An early check-in still under way keeps its place: its pass arms the next alarm, or the alarm time does, as without
    // a warm-up.
    if (late < 0 && session?.kind === 'early' && session.phase === 'ringing') return this.#updateHold(at);
    // The next time is saved before ringing starts: a start that hangs must not let this alarm ring again after it was stopped.
    // It is the one after this alarm's time, which a warm-up has not reached yet.
    const { next, settings } = this.#arm(new Date(Math.max(this.#clock.now(), at)));
    // Started before its time, the morning warms up and rings at the alarm time; started from then on, it rings at once.
    const ringing = late < LATE_GRACE_MS ? this.#alarm.start('morning', late < 0 ? { ringsAt: armed.at } : undefined) : null;
    this.#updateHold(next);
    await Promise.all([ringing, this.#sync(next, settings)]);
  }

  // Settings saved before a setting existed lack it, so the defaults fill the gap.
  #settings() {
    return { ...defaultSettings(), ...this.#store.read('settings', defaultSettings()) };
  }

  #arm(after = this.#clock.now()) {
    const settings = this.#settings();
    const next = nextAlarm(settings, after);
    const at = next?.toISOString() ?? null;
    this.#store.write('armed', { at });
    log.info('arming', 'armed', { alarmAt: at });
    return { next, settings };
  }

  #syncStored(at) {
    return this.#sync(new Date(at), this.#settings());
  }

  #sync(next, settings) {
    const sync = this.#syncing.then(() => this.#system.syncTasks(next, reminderFor(settings, next), asksForPlan(settings)));
    this.#syncing = sync.catch(() => {});
    return sync;
  }

  // A running session keeps the laptop awake and the model loaded by itself, so this only releases what it took. A cold
  // vision model can take a while to load, so it starts loading now and is ready by the time the bed is checked. The
  // warm-up opens the page, and its camera models, a minute later, so on a laptop short of memory the two don't load at
  // once. Keep-awake is one claim shared with the session, and a session ending inside the wait lets go of it, so the wait
  // claims it again on every tick; a model the session unloaded is warmed again when the morning starts.
  #updateHold(at) {
    const now = this.#clock.now();
    const wanted = at !== null && now >= at - WAKE_LEAD_MS && now < at;
    if (wanted) this.#system.keepAwake(true);
    if (wanted === this.#holding) return;
    this.#holding = wanted;
    if (wanted) {
      this.#vision.warm();
    } else if (!isActive(this.#alarm.current())) {
      this.#system.keepAwake(false);
      this.#vision.release();
    }
  }
}
