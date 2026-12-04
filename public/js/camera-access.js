import { meanLuminance } from './camera-readings.js';
import { pickCamera, videoConstraints } from './logic/camera.js';

// A 1280-wide frame at this quality stays well under the server's 1 MB body limit.
const JPEG_QUALITY = 0.8;
const HAVE_CURRENT_DATA = 2;
// A run takes a fraction of a second, even on the CPU; one this late means the worker has stopped.
const STOPPED_ANSWERING_MS = 10_000;
const CLOSE_GRACE_MS = 2000;
const NOTHING_SEEN = { poses: [], scores: [], objects: [], bedPoses: [] };
let lightSample = null;

export const stopStream = (stream) => {
  for (const track of stream?.getTracks() ?? []) track.stop();
};

// Labels stay empty until the page has had camera access once.
export async function findCamera(match) {
  let devices = await navigator.mediaDevices.enumerateDevices();
  if (devices.some((d) => d.kind === 'videoinput' && !d.label)) {
    stopStream(await navigator.mediaDevices.getUserMedia({ video: true }));
    devices = await navigator.mediaDevices.enumerateDevices();
  }
  return pickCamera(devices, match);
}

// The models load and run in a worker, so the page never waits on them. `detect` hands over the current frame whenever
// the last one is done and returns the newest results, a frame behind. A worker that fails or stops answering makes
// `detect` throw, so the caller falls back as for any broken model.
export async function loadPerception(video, timeoutMs) {
  const worker = new Worker(new URL('./perception-worker.js', import.meta.url), { type: 'module' });
  let latest = NOTHING_SEEN;
  let sentAt = null;
  let broken = null;
  let closed = false;
  const perception = (engine) => ({
    engine,
    detect(nowMs) {
      if (broken) throw broken;
      if (sentAt !== null && performance.now() - sentAt > STOPPED_ANSWERING_MS) throw new Error('The pose model stopped answering');
      if (sentAt === null && video.readyState >= HAVE_CURRENT_DATA && video.videoWidth > 0) {
        sentAt = performance.now();
        createImageBitmap(video).then(
          // A frame taken just before close() is let go, never sent to models being closed.
          (frame) => (closed ? frame.close() : worker.postMessage({ frame, timestamp: nowMs }, [frame])),
          // Old results must not stand in for a frame that could not be read.
          () => {
            sentAt = null;
            latest = NOTHING_SEEN;
          },
        );
      }
      return latest;
    },
    // The models are closed first; a worker that can't close them goes anyway.
    close() {
      closed = true;
      if (broken) return worker.terminate();
      worker.postMessage({ close: true });
      setTimeout(() => worker.terminate(), CLOSE_GRACE_MS);
    },
  });
  return new Promise((resolve, reject) => {
    let ready = false;
    // A slow load and a failed one need different fixes, so a slow one is named as such. Either way the worker goes at
    // once, so a late load never leaves one running.
    const fail = (error) => {
      clearTimeout(timer);
      worker.terminate();
      reject(error);
    };
    const failToLoad = (why) => fail(new Error('The pose model did not load', { cause: new Error(why) }));
    const timer = setTimeout(() => fail(Object.assign(new Error('The pose model took too long to load'), { name: 'TimeoutError' })), timeoutMs);
    worker.onmessage = ({ data }) => {
      if (data.results) {
        latest = data.results;
        sentAt = null;
      } else if (data.engine) {
        ready = true;
        clearTimeout(timer);
        resolve(perception(data.engine));
      } else if ('loadError' in data) failToLoad(data.loadError);
      else if ('broken' in data) broken = new Error(data.broken);
      else if (data.closed) worker.terminate();
    };
    // Handled here, as a failed load or a broken model, rather than as an error in the page.
    worker.onerror = (event) => {
      event.preventDefault();
      const why = event.message || 'The camera worker failed';
      if (ready) broken = new Error(why);
      else failToLoad(why);
    };
  });
}

export const openCamera = (device) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(device) });

// Frames stay in memory: drawn to a canvas at the given width and sent once to the local model, never saved.
export function grabFrame(video, width) {
  const scale = width / video.videoWidth;
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(video.videoWidth * scale), height: Math.round(video.videoHeight * scale) });
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return { imageBase64: canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1], width: canvas.width, height: canvas.height };
}

// A tiny copy of the frame is enough to judge brightness; it stays in memory like every frame.
export function frameLight(video) {
  lightSample ??= Object.assign(document.createElement('canvas'), { width: 64, height: 48 }).getContext('2d', { willReadFrequently: true });
  lightSample.drawImage(video, 0, 0, 64, 48);
  return meanLuminance(lightSample.getImageData(0, 0, 64, 48).data);
}
