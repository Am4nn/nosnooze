import { meanLuminance } from './camera-readings.js';
import { pickCamera, videoConstraints } from './logic/camera.js';

// A 1280-wide frame at this quality stays well under the server's 1 MB body limit.
const JPEG_QUALITY = 0.8;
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

// A model that arrives after the timeout is closed at once, so a slow load never leaves one running. A slow load and a
// failed one need different fixes, so a slow one is named as such.
export async function loadPerception(video, timeoutMs) {
  const { createPerception } = await import('./perception.js');
  const loading = createPerception(video);
  let timer;
  const slow = Object.assign(new Error('The pose model took too long to load'), { name: 'TimeoutError' });
  const timeout = new Promise((resolve, reject) => (timer = setTimeout(() => reject(slow), timeoutMs)));
  try {
    return await Promise.race([loading, timeout]);
  } catch (error) {
    loading.then((late) => late.close(), () => {});
    throw error === slow ? slow : new Error('The pose model did not load', { cause: error });
  } finally {
    clearTimeout(timer);
  }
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
