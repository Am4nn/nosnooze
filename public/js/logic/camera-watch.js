// How the alarm tells a camera that stopped from a page that stopped, and how it brings the camera back.

// Covers a camera that never opens or never sends its first frame, as well as one that stops.
const NO_FRAMES_MS = 5000;
// A timer this late shows the page itself was held up, as when the laptop runs short of memory. A still, sleeping person
// still sends frames, so only the page stopping can explain a gap the camera did not cause.
const PAUSE_LAG_MS = 1000;
// Frames at most this far apart are a steady stream, and this long of one means the camera is back.
const STEADY_GAP_MS = 500;
const STEADY_MS = 2000;
const RETRY_MS = 10_000;
// A model load is slow and heavy, so a failed one is tried again less often.
const MODEL_RETRY_MS = 30_000;

// What a gap in the frames was, or null while it is too short to say. A gap the page was held up in is the page's pause;
// frames that stop, or a track that stays muted, while the page runs on time are a silent camera.
export function frameGap(gapMs, lagMs, mutedMs) {
  if (gapMs < NO_FRAMES_MS && mutedMs < NO_FRAMES_MS) return null;
  return lagMs >= PAUSE_LAG_MS ? 'page-pause' : 'camera-silent';
}

// How long after a camera or model failure it is tried again.
export const retryDelay = (reason) => (reason === 'model' ? MODEL_RETRY_MS : RETRY_MS);

// When the stream of frames that `nowMs` belongs to began, given the frame before it.
export const steadySince = (since, lastFrameMs, nowMs) => (since !== null && nowMs - lastFrameMs <= STEADY_GAP_MS ? since : nowMs);

export const steadyFor = (since, lastFrameMs, nowMs) => since !== null && nowMs - lastFrameMs <= STEADY_GAP_MS && nowMs - since >= STEADY_MS;
