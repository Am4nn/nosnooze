// Records an alarm's camera session to this laptop's own server, to tune the tracking on: the picture shrunk to 640 wide
// at about 15 frames a second, and the lines of public/js/logic/recording.js. Nothing here may hold up the camera or the
// alarm: the video is encoded by the browser off this page's thread, and an upload that fails is dropped, never retried.
const VIDEO_WIDTH = 640;
const VIDEO_FPS = 15;
const VIDEO_BITS_PER_S = 1_000_000;
const CHUNK_MS = 5000;
const FLUSH_MS = 5000;
// Video pieces and batches of lines stay under the server's 1 MB body limit once sent as base64 or JSON.
const MAX_PIECE_BYTES = 600_000;
const MAX_BATCH_CHARS = 700_000;
// A stuck upload must not hold up the ones behind it.
const UPLOAD_TIMEOUT_MS = 10_000;
// Uploads waiting their turn behind the one being sent: a 5 s chunk can take two pieces, so this rides out one upload
// that takes a few chunks' time. A server that cannot keep up costs the recording, never memory.
const MAX_WAITING = 6;
// The server's answers that this session may record no more: the switch is off, the alarm is over, its recordings were
// deleted, or the disk is short of room.
const DELETED = 410;
const REFUSED = [403, 409, DELETED, 507];
// Failed uploads in a row, of any kind, after which the recording ends rather than say all session that it records.
const MAX_FAILURES = 3;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

const post = (path, body) => fetch(path, { method: 'POST', headers: JSON_HEADERS, body, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) }).catch(() => null);

const base64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Chrome's recorder encodes a camera track at the camera's own size and rate, whatever a clone of it is constrained to
// (its settings say 640×360 at 15, its file is 1280×720 at 20), so the picture is drawn small onto a canvas instead.
function smallPicture(video) {
  const size = { width: VIDEO_WIDTH, height: Math.round((VIDEO_WIDTH * video.videoHeight) / video.videoWidth) };
  const canvas = Object.assign(document.createElement('canvas'), size);
  const context = canvas.getContext('2d');
  const timer = setInterval(() => context.drawImage(video, 0, 0, size.width, size.height), 1000 / VIDEO_FPS);
  const stream = canvas.captureStream(VIDEO_FPS);
  return {
    stream,
    stop() {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop();
    },
  };
}

// `video` shows the camera. `clock` turns the page's clock into ms since the session started. `onKept` is called once the
// server has taken something in; `onEnded`, with whether its recordings were deleted, once the server has refused this
// session or kept failing, which ends the recording then and there. `add` takes a line; `stop` ends the recording and
// sends what is left.
export function startRecording({ video, startedAt, clock, log, onKept, onEnded }) {
  const lines = [];
  let chars = 0;
  // Each upload goes in turn, so the video's pieces reach its file in order, and the lines theirs.
  let sending = Promise.resolve();
  let waiting = 0;
  let kept = false;
  let ended = false;
  let failures = 0;
  let warned = false;
  const dropped = (what, status) => {
    if (warned) return;
    warned = true;
    log.warn('recording dropped', { what, status });
  };
  // False, and nothing sent, while too many uploads already wait.
  const queue = (upload) => {
    if (waiting > MAX_WAITING) return false;
    waiting += 1;
    sending = sending
      .then(upload)
      .catch(() => null)
      .then(() => (waiting -= 1));
    return true;
  };
  // The server's answer when it took the upload in, null otherwise.
  const upload = async (what, path, body) => {
    if (ended) return null;
    const res = await post(path, body);
    if (REFUSED.includes(res?.status)) {
      end(res.status);
      return null;
    }
    if (!res?.ok) {
      dropped(what, res?.status ?? null);
      failures += 1;
      if (failures >= MAX_FAILURES) end('failing');
      return null;
    }
    failures = 0;
    if (!kept) {
      kept = true;
      onKept();
    }
    return res;
  };
  const flush = () => {
    if (!lines.length || ended) return;
    const body = `{"startedAt":${JSON.stringify(startedAt)},"lines":[${lines.join(',')}]}`;
    lines.length = 0;
    chars = 0;
    if (!queue(() => upload('frames', '/api/recordings/frames', body))) dropped('frames', 'behind');
  };
  const add = (line) => {
    if (ended) return;
    const text = JSON.stringify(line);
    if (chars + text.length > MAX_BATCH_CHARS) flush();
    lines.push(text);
    chars += text.length;
  };

  let picture = null;
  let recorder = null;
  let stopped = false;
  let videoAt = null;
  // The video's number once its first piece is in. A piece lost leaves a hole the rest of the file cannot be read past,
  // so the video ends there; the lines go on.
  let part;
  let videoOver = false;
  const endVideo = () => {
    videoOver = true;
    if (recorder?.state === 'recording') recorder.stop();
    picture?.stop();
  };
  const sendPiece = async (piece) => {
    if (videoOver) return;
    const res = await upload('video', '/api/recordings/video', JSON.stringify({ startedAt, part, chunk: await base64(piece) }));
    if (!res) return endVideo();
    if (part !== undefined) return;
    ({ part } = await res.json());
    add({ t: videoAt, video: part });
    if (stopped) flush();
  };
  const sendChunk = (blob) => {
    for (let at = 0; at < blob.size && !videoOver; at += MAX_PIECE_BYTES) {
      const piece = blob.slice(at, at + MAX_PIECE_BYTES);
      if (queue(() => sendPiece(piece))) continue;
      dropped('video', 'behind');
      endVideo();
    }
  };
  try {
    picture = smallPicture(video);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
    recorder = new MediaRecorder(picture.stream, { mimeType, videoBitsPerSecond: VIDEO_BITS_PER_S });
    recorder.ondataavailable = ({ data }) => data.size && sendChunk(data);
    recorder.onstart = () => (videoAt = clock(performance.now()));
    recorder.start(CHUNK_MS);
  } catch (error) {
    // The numbers are still worth keeping without the picture.
    picture?.stop();
    recorder = null;
    log.warn('recording video failed', { error: error.name });
  }
  const timer = setInterval(flush, FLUSH_MS);
  // why: the server's refusal, or 'failing'.
  const end = (why) => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    endVideo();
    lines.length = 0;
    log.info('recording ended', { why });
    onEnded(why === DELETED);
  };
  log.info('recording', { video: Boolean(recorder) });
  return {
    add,
    stop() {
      stopped = true;
      clearInterval(timer);
      if (recorder?.state === 'recording') recorder.stop();
      picture?.stop();
      flush();
    },
  };
}
