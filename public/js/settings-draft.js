// Unsaved Settings outlive a page change, but only while the settings they were made against are still the saved ones;
// a save from elsewhere in between would otherwise be overwritten unseen.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function restoreDraft(kept, saved) {
  if (!kept) return { draft: null, stale: false };
  return same(kept.saved, saved) ? { draft: kept.draft, stale: false } : { draft: null, stale: true };
}
