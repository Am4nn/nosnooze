// Body poses from YOLO11n-pose, run by ONNX Runtime on the GPU through WebGPU, or on the CPU where WebGPU fails.
import * as ort from '/vendor/ort.bundle.min.mjs';
import { INPUT, letterbox, peopleFrom } from './logic/yolo.js';

// The grey the model was trained to see around a letterboxed picture.
const PAD = 'rgb(114, 114, 114)';
const PIXELS = INPUT.width * INPUT.height;

// More threads need a cross-origin isolated page, which would loosen the headers every page is served with.
ort.env.wasm.numThreads = 1;

async function createSession(bytes) {
  try {
    return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] }), backend: 'webgpu' };
  } catch (gpuError) {
    console.warn('WebGPU failed for the YOLO11 pose model, using the CPU:', gpuError);
    return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }), backend: 'wasm' };
  }
}

export async function createYoloPose(bytes, maxPoses) {
  const { session, backend } = await createSession(bytes);
  const picture = new OffscreenCanvas(INPUT.width, INPUT.height).getContext('2d', { willReadFrequently: true });
  const input = new Float32Array(3 * PIXELS);
  const run = async () => (await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, INPUT.height, INPUT.width]) }))[session.outputNames[0]].data;
  // The first run builds the GPU's programs and takes seconds; done while loading, it costs no frames once the camera runs.
  await run();
  return {
    backend,
    // The frame is copied before the first await, so the poses are of the moment this was called.
    async estimate(source, width, height) {
      const place = letterbox(width, height);
      picture.fillStyle = PAD;
      picture.fillRect(0, 0, INPUT.width, INPUT.height);
      picture.drawImage(source, place.x, place.y, place.w, place.h);
      const { data } = picture.getImageData(0, 0, INPUT.width, INPUT.height);
      for (let i = 0; i < PIXELS; i++) {
        input[i] = data[4 * i] / 255;
        input[PIXELS + i] = data[4 * i + 1] / 255;
        input[2 * PIXELS + i] = data[4 * i + 2] / 255;
      }
      return peopleFrom(await run(), { width, height }, maxPoses);
    },
    close: () => session.release(),
  };
}
