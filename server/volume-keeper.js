// The level they left the laptop at is kept on disk from before the alarm or the sound test raises it until it is put back,
// so a restart or a quit in between still puts it back. Steps run one at a time in the order asked, so a raise still under
// way can never land after the restore that follows it.
const KEPT = 'volume-restore';

export function createVolumeKeeper({ system, store }) {
  let last = Promise.resolve();
  const inTurn = (step) => (last = last.then(step, step));
  return {
    // A level already kept is from before whatever raised it first, so a raised one never takes its place.
    keep: () => inTurn(async () => {
      if (store.readSafely(KEPT, null)) return;
      const [level, muted] = (await system.readVolume()).trim().split(' ');
      store.write(KEPT, { level: Number(level), muted: muted === 'True' });
    }),
    // Their own level comes back when the alarm stops, so the volume it rings at is the one in Settings.
    raise: () => inTurn(() => system.prepareAudio(store.readSafely('settings', null)?.alarmVolume ?? 1)),
    // Null once it is back, or when none was kept.
    keptLevel: () => store.readSafely(KEPT, null)?.level ?? null,
    // Forgotten only once it is back, so a restore that fails is tried again later.
    restore: () => inTurn(async () => {
      const kept = store.readSafely(KEPT, null);
      if (!kept) return;
      await system.restoreVolume(kept);
      store.remove(KEPT);
    }),
  };
}
