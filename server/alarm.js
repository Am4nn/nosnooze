import { isActive, isRehearsal } from '../public/js/logic/active.js';
import { dueRecheck, reduce, startSession } from './session.js';

export const STOP_PHRASE = 'i am awake and i choose to stop this alarm';
const HEARTBEAT_TIMEOUT = 10_000;
// Closing the old window and starting Chrome can take a while after a wake, so a page just opened gets this long for its first beat.
const FIRST_BEAT_MS = 30_000;

const normalize = (text) => String(text ?? '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

export class AlarmController {
  #system;
  #vision;
  #store;
  #clock;
  #session;
  // When the page must next be heard from, or it counts as lost.
  #pageDueAt = null;
  // Told of each change a pass, stop, Esc or give-up makes, so the app window can follow how the session ended.
  #onChange;

  // The vision model only checks the bed, which the re-check never asks for, so only a ringing morning routine keeps it loaded.
  constructor({ system, store, clock, vision, onChange = () => {} }) {
    this.#system = system;
    this.#vision = vision;
    this.#store = store;
    this.#clock = clock;
    this.#onChange = onChange;
    this.#session = store.readSafely('session', null);
    // A restart drops the sleep block and the loaded model, so a session still in progress has to claim them again.
    if (isActive(this.#session)) this.#system.keepAwake(true);
    if (this.#session?.phase === 'ringing') this.#system.keepDisplayOn(true);
    if (this.#ringingMorning()) this.#vision.warm();
  }

  current() {
    return this.#session;
  }

  async start(kind, details) {
    // A session left over from while the laptop was off is settled first, so a stale re-check cannot take this start's place.
    // A rehearsal gives way, so practice can never take the place of the real alarm.
    this.#apply({ type: 'tick' });
    if (this.#session?.phase === 'ringing' && !isRehearsal(this.#session)) return this.#session;
    this.#save(startSession(kind, this.#clock.now(), details));
    // Counted as alive from here, so a tick during the slow steps below does not open a second page.
    this.#pageDueAt = this.#clock.now().getTime() + FIRST_BEAT_MS;
    this.#system.keepAwake(true);
    this.#system.keepDisplayOn(true);
    if (this.#ringingMorning()) this.#vision.warm();
    // Each step is independent: one failing must never keep the others from running.
    await this.#prepareAudio();
    await this.#attempt(() => this.#system.lamp(true));
    await this.#openPage();
    return this.#session;
  }

  // A hidden page can neither see them nor be seen, so only a page in front counts as alive.
  heartbeat(hidden) {
    if (!hidden) this.#pageDueAt = this.#clock.now().getTime() + HEARTBEAT_TIMEOUT;
  }

  async pass() {
    return this.#apply({ type: 'pass' });
  }

  async stop(phrase) {
    if (normalize(phrase) !== STOP_PHRASE) throw new Error('wrong phrase');
    return this.#apply({ type: 'stop' });
  }

  // Practice ends with Esc, no phrase. Only the session the page names can end, so a page left over from a rehearsal
  // cannot end the morning that took its place.
  async endRehearsal(startedAt) {
    if (!isRehearsal(this.#session) || this.#session.startedAt !== startedAt) throw new Error('Only a rehearsal ends with Esc; this alarm needs the stop phrase.');
    return this.#apply({ type: 'stop' });
  }

  async tick() {
    const now = this.#clock.now();
    if (!this.#session) return;
    if (dueRecheck(this.#session, now)) return void (await this.start('recheck', isRehearsal(this.#session) ? { rehearsal: true } : undefined));
    this.#apply({ type: 'tick' });
    if (this.#session.phase !== 'ringing') return;
    // Set again on every tick: a mute key pressed at the desk, or speakers that reconnect late, must not quiet the alarm.
    const audio = this.#prepareAudio();
    if (this.#pageDueAt === null || now.getTime() >= this.#pageDueAt) await this.#openPage();
    await audio;
  }

  #apply(event) {
    const before = this.#session;
    if (!before) return null;
    const after = reduce(before, event, this.#clock.now());
    if (after === before) return after;
    this.#save(after);
    if (before.phase === 'ringing' && after.phase !== 'ringing') {
      this.#vision.release();
      this.#system.keepDisplayOn(false);
    }
    if (isActive(before) && !isActive(after)) this.#system.keepAwake(false);
    this.#onChange(before, after);
    return after;
  }

  async #openPage() {
    // Counted as alive while it opens, so a slow launch is not started again by the next tick.
    this.#pageDueAt = this.#clock.now().getTime() + FIRST_BEAT_MS;
    const opened = await this.#attempt(() => this.#system.openAlarmPage());
    // A launch that failed leaves no page to wait for, so it is tried again soon.
    this.#pageDueAt = this.#clock.now().getTime() + (opened ? FIRST_BEAT_MS : HEARTBEAT_TIMEOUT);
  }

  #prepareAudio() {
    return this.#attempt(() => this.#system.prepareAudio());
  }

  // A failed step is retried by the tick watchdog rather than aborting the alarm.
  async #attempt(step) {
    try {
      await step();
      return true;
    } catch {
      return false;
    }
  }

  #ringingMorning() {
    return this.#session?.phase === 'ringing' && this.#session.kind !== 'recheck';
  }

  #save(session) {
    this.#session = session;
    this.#store.write('session', session);
  }
}
