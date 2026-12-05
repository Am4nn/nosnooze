import { isActive, isRehearsal, ringAt } from '../public/js/logic/active.js';
import { log } from './log.js';
import { recordMorning } from './mornings.js';
import { dueRecheck, reduce, startSession } from './session.js';

export const STOP_PHRASE = 'i am awake and i choose to stop this alarm';
const HEARTBEAT_TIMEOUT = 10_000;
// Starting Chrome can take a while after a wake, so a page just opened gets this long for its first beat.
const FIRST_BEAT_MS = 30_000;
// Before Chrome starts, a window left on the alarm's profile can take up to about 85 s to close: a hidden app window hears
// the ask only with its once-a-minute beat, and one that has to be forced leaves the camera 10 s to recover. A page being
// opened counts as alive this long, so only an open that is stuck is tried again.
const OPENING_MS = 120_000;
// A page that has not been heard from this long while it rings leaves the laptop silent, so the server makes the noise itself.
const BACKUP_SOUND_AFTER_MS = 30_000;
// A screen switched off while it rings comes back within this long.
const SCREEN_ON_EVERY_MS = 10_000;
// A laptop short of memory can stall the alarm page, so the log follows the free memory while it rings.
const MEMORY_EVERY_MS = 60_000;
// They are asleep through a countdown, so the volume goes up and the lamp comes on only this long before the ring: in
// time for the song, never early enough to wake them before it.
const RING_PREP_MS = 10_000;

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
  #screenOnAt = null;
  #memoryAt = -Infinity;
  // Any beat counts, hidden or not: songs keep playing in a hidden page.
  #lastBeatAt;
  #backupSoundOn = false;
  // Keeps the volume they left the laptop at while it rings, and puts it back after.
  #volume;
  // The lamp comes on once per ring, when the ring comes.
  #lampDue = false;
  // Pages being opened. The old page can still beat while it closes, which must not cut the new one's time short.
  #opening = 0;

  // The vision model only checks the bed, which the re-check never asks for, so only a ringing morning routine keeps it loaded.
  constructor({ system, store, clock, vision, volume, onChange = () => {} }) {
    this.#system = system;
    this.#vision = vision;
    this.#store = store;
    this.#clock = clock;
    this.#volume = volume;
    this.#onChange = onChange;
    this.#session = store.readSafely('session', null);
    this.#lastBeatAt = clock.now().getTime();
    // A restart drops the sleep block and the loaded model, so a session still in progress has to claim them again.
    if (isActive(this.#session)) this.#system.keepAwake(true);
    if (this.#session?.phase === 'ringing') this.#system.keepDisplayOn(true);
    if (this.#ringingMorning()) this.#vision.warm();
    // A restart in a countdown still owes the ring its lamp; one after the ring finds it on already.
    this.#lampDue = this.#session?.phase === 'ringing' && !this.#ringIsNear();
    // A volume a restart or a quit left raised goes back now, unless a ring is still on; that one puts it back when it stops.
    if (this.#session?.phase !== 'ringing') this.#attempt('volume', () => this.#volume.restore());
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
    log.info('session', 'start', { kind });
    this.#logMemory();
    // Counted as alive from here, so a tick during the slow steps below does not open a second page.
    this.#pageDueAt = this.#clock.now().getTime() + FIRST_BEAT_MS;
    this.#system.keepAwake(true);
    this.#system.keepDisplayOn(true);
    this.#lastBeatAt = this.#clock.now().getTime();
    if (this.#ringingMorning()) this.#vision.warm();
    // Each step is independent: one failing must never keep the others from running.
    await this.#wakeScreen();
    await this.#attempt('volume', () => this.#volume.keep());
    this.#lampDue = true;
    await this.#prepareRing();
    this.#openPage(true);
    return this.#session;
  }

  // A hidden page can neither see them nor be seen, so only a page in front counts as alive. The ringing session keeps how
  // far its page got, so a page opened again carries on from there; only the page of this session may say.
  heartbeat(hidden, { startedAt, progress } = {}) {
    this.#lastBeatAt = this.#clock.now().getTime();
    this.#setBackupSound(false);
    if (!hidden && !this.#opening) this.#pageDueAt = this.#clock.now().getTime() + HEARTBEAT_TIMEOUT;
    const session = this.#session;
    const ours = session?.phase === 'ringing' && startedAt === session.startedAt && typeof progress === 'object' && progress !== null && !Array.isArray(progress);
    // The page sends it with every beat, so it is saved only when it changed.
    if (ours && JSON.stringify(progress) !== JSON.stringify(session.progress)) this.#save({ ...session, progress });
  }

  // The page's pass says how the morning went: when they first stood and how long each task took.
  async pass(details) {
    const morning = this.#session?.phase === 'ringing' && this.#session.kind !== 'recheck' && !isRehearsal(this.#session);
    return this.#apply({ ...details, type: 'pass', plan: morning ? this.#takePlan() : '' });
  }

  async stop(phrase) {
    if (normalize(phrase) !== STOP_PHRASE) throw new Error('wrong phrase');
    return this.#apply({ type: 'stop' });
  }

  // A re-check opens in a window and looks first, with the song off. Seen back in bed, or left without a click, it goes
  // full screen with the song: the page asks for that once, and asking again changes nothing.
  async escalate() {
    if (this.#session?.phase !== 'ringing' || this.#session.kind !== 'recheck') throw new Error('Only a ringing re-check goes full screen.');
    if (this.#session.escalatedAt) return this.#session;
    this.#save({ ...this.#session, escalatedAt: this.#clock.now().toISOString() });
    log.info('session', 'escalate');
    this.#openPage(true);
    return this.#session;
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
    // The re-check takes the morning's place, so it carries the morning along for its record, which has no use for how far
    // the morning's page got.
    if (dueRecheck(this.#session, now)) {
      const { progress, ...morning } = this.#session;
      return void (await this.start('recheck', isRehearsal(this.#session) ? { rehearsal: true } : { morning }));
    }
    this.#apply({ type: 'tick' });
    if (this.#session.phase !== 'ringing') return;
    // Set again on every tick: a mute key pressed at the desk, or speakers that reconnect late, must not quiet the alarm.
    const audio = this.#prepareRing();
    if (this.#screenOnAt === null || now.getTime() - this.#screenOnAt >= SCREEN_ON_EVERY_MS) await this.#wakeScreen();
    if (now.getTime() - this.#memoryAt >= MEMORY_EVERY_MS) this.#logMemory();
    if (this.#pageDueAt === null || now.getTime() >= this.#pageDueAt) {
      log.warn('session', 'page silent');
      await this.#openPage(false);
    }
    // Before the ring even a live page plays nothing, so a page lost by then is missed only from the ring on. A re-check
    // that only looks is quiet by design, so the wait for its window is not silence to fill.
    const silent = now.getTime() - Math.max(this.#lastBeatAt, Date.parse(ringAt(this.#session))) >= BACKUP_SOUND_AFTER_MS;
    if (silent && !(this.#opening && this.#quietLook())) this.#setBackupSound(true);
    await audio;
  }

  #setBackupSound(on) {
    if (this.#backupSoundOn === on) return;
    this.#backupSoundOn = on;
    this.#system.backupSound(on);
    if (on) log.warn('session', 'backup sound on');
    else log.info('session', 'backup sound off');
  }

  #apply(event) {
    const before = this.#session;
    if (!before) return null;
    const after = reduce(before, event, this.#clock.now());
    if (after === before) return after;
    this.#save(after);
    log.info('session', 'phase', { kind: after.kind, from: before.phase, to: after.phase, by: event.type, recheckDueAt: after.recheckDueAt });
    if (before.phase === 'ringing' && after.phase !== 'ringing') {
      this.#vision.release();
      this.#system.keepDisplayOn(false);
      this.#setBackupSound(false);
      this.#attempt('volume', () => this.#volume.restore());
    }
    if (isActive(before) && !isActive(after)) {
      this.#system.keepAwake(false);
      this.#attempt('record', () => recordMorning(after));
    }
    this.#onChange(before, after);
    return after;
  }

  // Until it has gone full screen, a re-check only looks, and it does so in a normal window, opened again the same way.
  #quietLook() {
    return this.#session.kind === 'recheck' && !this.#session.escalatedAt;
  }

  // A start or an escalation does not wait for it: the window that asked closes itself on the answer, and only then is the
  // alarm's profile free for the page. A page found silent closes nothing itself, so it is not waited for.
  async #openPage(oldPageCloses) {
    this.#pageDueAt = this.#clock.now().getTime() + OPENING_MS;
    this.#opening += 1;
    const windowed = this.#quietLook();
    const asked = this.#clock.now().getTime();
    const { kind, startedAt, ringsAt } = this.#session ?? {};
    try {
      const opened = await this.#attempt('page', () => (windowed ? this.#system.openAlarmWindow(oldPageCloses) : this.#system.openAlarmPage(oldPageCloses)));
      if (opened) log.info('session', 'page opened', { windowed });
      // A rehearsal's countdown is their time to lie down, so it runs from when its screen shows, however long the window
      // before it took to close. A morning rings at its time whatever happens.
      const current = this.#session;
      if (opened && oldPageCloses && kind === 'rehearsal' && ringsAt && current?.startedAt === startedAt && current.phase === 'ringing') {
        this.#save({ ...current, ringsAt: new Date(Date.parse(ringsAt) + this.#clock.now().getTime() - asked).toISOString() });
      }
      // A page opened for a start or an escalation has its silence counted from its launch, however long the old page took
      // to close; one opened again after going silent does not, so a page that keeps failing still brings the backup sound.
      if (opened && oldPageCloses) this.#lastBeatAt = this.#clock.now().getTime();
      // A launch that failed leaves no page to wait for, so it is tried again soon.
      this.#pageDueAt = this.#clock.now().getTime() + (opened ? FIRST_BEAT_MS : HEARTBEAT_TIMEOUT);
    } finally {
      this.#opening -= 1;
    }
  }

  #logMemory() {
    this.#memoryAt = this.#clock.now().getTime();
    this.#attempt('memory', async () => log.info('system', 'memory', await this.#system.readMemory()));
  }

  #ringIsNear() {
    return this.#clock.now().getTime() >= Date.parse(ringAt(this.#session)) - RING_PREP_MS;
  }

  async #prepareRing() {
    if (!this.#ringIsNear()) return;
    await this.#attempt('audio', () => this.#volume.raise());
    if (!this.#lampDue) return;
    this.#lampDue = false;
    await this.#attempt('lamp', () => this.#system.lamp(true));
  }

  // After Fn+F6, or a wake by a timer, Windows keeps the screen dark until there is input.
  #wakeScreen() {
    this.#screenOnAt = this.#clock.now().getTime();
    return this.#attempt('screen', () => this.#system.screenOn());
  }

  // A failed step is retried by the tick watchdog rather than aborting the alarm.
  async #attempt(name, step) {
    try {
      await step();
      return true;
    } catch (error) {
      log.warn('session', 'step failed', { step: name, error: error.message });
      return false;
    }
  }

  // A plan is for one morning: the pass uses it up, and the morning keeps it for its record. Only while Plan when you
  // stand is on was it shown, so only then is it used.
  #takePlan() {
    const settings = this.#store.readSafely('settings', null);
    if (!settings?.extras?.plan || !settings.plan) return '';
    this.#store.write('settings', { ...settings, plan: '' });
    log.info('session', 'plan used');
    return settings.plan;
  }

  #ringingMorning() {
    return this.#session?.phase === 'ringing' && this.#session.kind !== 'recheck';
  }

  #save(session) {
    this.#session = session;
    this.#store.write('session', session);
  }
}
