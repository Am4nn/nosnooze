import { WAKE_LEAD_MS, defaultSettings, nextAlarm } from './schedule.js';
import { isActive } from '../public/js/logic/active.js';

// A laptop that was off for longer than this missed the alarm; ringing hours late would only be noise.
export const LATE_GRACE_MS = 2 * 60 * 60_000;

// The server decides when the alarm rings; the scheduled task only wakes the laptop. From then until the alarm
// session takes over, the server itself keeps the laptop from falling back asleep.
export class Arming {
  #store;
  #alarm;
  #system;
  #vision;
  #clock;
  #holding = false;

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
    await this.#system.syncTasks(next, settings.reminderTime);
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
    await this.#system.syncTasks(next, settings.reminderTime);
  }

  async tick() {
    const armed = this.#store.readSafely('armed', null);
    if (!armed) return this.rearm();
    if (!armed.at) return;
    const at = new Date(armed.at);
    const late = this.#clock.now() - at;
    if (late < 0) return this.#updateHold(at);
    // The next time is saved before ringing starts: a start that hangs must not let this alarm ring again after it was stopped.
    const { next, settings } = this.#arm();
    const ringing = late < LATE_GRACE_MS ? this.#alarm.start('morning') : null;
    this.#updateHold(next);
    await Promise.all([ringing, this.#system.syncTasks(next, settings.reminderTime)]);
  }

  #arm(after = this.#clock.now()) {
    const settings = this.#store.read('settings', defaultSettings());
    const next = nextAlarm(settings, after);
    this.#store.write('armed', { at: next?.toISOString() ?? null });
    return { next, settings };
  }

  #syncStored(at) {
    return this.#system.syncTasks(new Date(at), this.#store.read('settings', defaultSettings()).reminderTime);
  }

  // A running session keeps the laptop awake and the model loaded by itself, so this only releases what it took. A cold
  // vision model can take a while to load, so it starts loading now and is ready by the time the bed is checked.
  #updateHold(at) {
    const now = this.#clock.now();
    const wanted = at !== null && now >= at - WAKE_LEAD_MS && now < at;
    if (wanted === this.#holding) return;
    this.#holding = wanted;
    if (wanted) {
      this.#system.keepAwake(true);
      this.#vision.warm();
    } else if (!isActive(this.#alarm.current())) {
      this.#system.keepAwake(false);
      this.#vision.release();
    }
  }
}
