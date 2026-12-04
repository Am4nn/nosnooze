import { FilesetResolver, ObjectDetector, PoseLandmarker } from '/vendor/vision_bundle.mjs';

const OBJECT_INTERVAL_MS = 500;
const MAX_POSES = 2;
// Measured on photos of the room with nobody in it: at the default 0.5 the model found a body in an empty chair in 7 of
// 7 and on a rumpled bed in 3 of 6; at 0.7, in 1 of 7 and 1 of 6. Someone standing behind the chair was found in 5 of 5
// either way, and the full and heavy models did no better.
const MIN_POSE_CONFIDENCE = 0.7;
// As the bed watcher, 0.5 found someone lying in plain view on 1 of 2 photos and 0.7 on none; fakes on an empty bed
// rose from 1 of 6 to 4 of 6, none passing the body check, and a fake body in the bed only keeps the alarm loud.
const BED_WATCH_CONFIDENCE = 0.5;
const MIN_OBJECT_SCORE = 0.3;
// A model's first run builds its GPU programs and takes seconds, longer than the alarm lets the camera go without a frame,
// so each runs once on a blank picture while loading, stamped before any frame.
const WARM_UP_PICTURE = new ImageData(64, 64);
const WARM_UP_AT_MS = 0;
// Served only when the downloaded file is the expected one.
const YOLO_MODEL_URL = '/api/models/pose';

// MediaPipe clears its loader's global after making each model and, in a module worker, loads it through this hook. A
// module runs only once, so the hook puts the global back for every model after the first.
self.import = async (url) => (globalThis.ModuleFactory = (await import(url)).default);

async function createWithFallback(create, modelAssetPath) {
  try {
    return await create({ modelAssetPath, delegate: 'GPU' });
  } catch (gpuError) {
    // Surfaced so a real failure (a missing model, say) is not mistaken for a mere lack of GPU.
    console.warn(`GPU delegate failed for ${modelAssetPath}, using CPU:`, gpuError);
    return create({ modelAssetPath, delegate: 'CPU' });
  }
}

const yoloTracker = (yolo) => ({
  engine: `yolo11-${yolo.backend}`,
  people: (frame) => yolo.estimate(frame, frame.width, frame.height),
  close: () => yolo.close(),
});

async function mediaPipeTracker(fileset, minConfidence) {
  const landmarker = await createWithFallback(
    (baseOptions) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions,
        runningMode: 'VIDEO',
        numPoses: MAX_POSES,
        minPoseDetectionConfidence: minConfidence,
        minPosePresenceConfidence: minConfidence,
        minTrackingConfidence: minConfidence,
      }),
    '/vendor/pose_landmarker_lite.task',
  );
  landmarker.detectForVideo(WARM_UP_PICTURE, WARM_UP_AT_MS);
  // This model gives no score for a whole person.
  const people = (frame, timestamp) => landmarker.detectForVideo(frame, timestamp).landmarks.map((landmarks) => ({ landmarks, score: null }));
  return { engine: 'mediapipe', people, close: () => landmarker.close() };
}

// YOLO11 when its file has been downloaded, since it takes far fewer chairs and blankets for people; otherwise the
// built-in model.
async function createPoseTracker(fileset) {
  const response = await fetch(YOLO_MODEL_URL).catch(() => null);
  if (response?.ok) {
    try {
      const { createYoloPose } = await import('./yolo-pose.js');
      return yoloTracker(await createYoloPose(await response.arrayBuffer(), MAX_POSES));
    } catch (error) {
      console.warn('YOLO11 did not load, using the built-in pose model:', error);
    }
  }
  return mediaPipeTracker(fileset, MIN_POSE_CONFIDENCE);
}

// YOLO11 misses someone lying in bed where the built-in model finds them, so that model keeps watching the bed beside it.
async function createBedWatcher(fileset) {
  try {
    return await mediaPipeTracker(fileset, BED_WATCH_CONFIDENCE);
  } catch (error) {
    console.warn('The built-in pose model did not load to watch the bed:', error);
    return null;
  }
}

export async function createPerception() {
  // A module worker cannot load MediaPipe's classic loader script.
  const fileset = await FilesetResolver.forVisionTasks('/vendor/wasm', true);
  const tracker = await createPoseTracker(fileset);
  // As the tracker, the built-in model already covers the bed.
  const bedWatcher = tracker.engine === 'mediapipe' ? null : await createBedWatcher(fileset);
  const objectDetector = await createWithFallback(
    (baseOptions) => ObjectDetector.createFromOptions(fileset, { baseOptions, runningMode: 'VIDEO', scoreThreshold: MIN_OBJECT_SCORE }),
    '/vendor/efficientdet_lite0.tflite',
  );
  objectDetector.detectForVideo(WARM_UP_PICTURE, WARM_UP_AT_MS);

  let objects = [];
  let lastObjectsAt = -Infinity;
  let bedPoses = [];
  let lastBedPosesAt = -Infinity;
  let lastTimestamp = WARM_UP_AT_MS;

  return {
    engine: tracker.engine,
    async detect(frame, nowMs) {
      // VIDEO mode throws unless timestamps strictly increase.
      const timestamp = Math.max(nowMs, lastTimestamp + 1);
      lastTimestamp = timestamp;
      if (timestamp - lastObjectsAt >= OBJECT_INTERVAL_MS) {
        lastObjectsAt = timestamp;
        objects = objectDetector.detectForVideo(frame, timestamp).detections.map(({ categories, boundingBox }) => ({
          label: categories[0].categoryName,
          score: categories[0].score,
          box: {
            x: boundingBox.originX / frame.width,
            y: boundingBox.originY / frame.height,
            w: boundingBox.width / frame.width,
            h: boundingBox.height / frame.height,
          },
        }));
      }
      // Half an interval after the objects, so the two never slow down the same frame.
      if (bedWatcher && timestamp - lastBedPosesAt >= OBJECT_INTERVAL_MS && timestamp - lastObjectsAt >= OBJECT_INTERVAL_MS / 2) {
        lastBedPosesAt = timestamp;
        bedPoses = bedWatcher.people(frame, timestamp).map((person) => person.landmarks);
      }
      const people = await tracker.people(frame, timestamp);
      return { poses: people.map((person) => person.landmarks), scores: people.map((person) => person.score), objects, bedPoses };
    },
    async close() {
      await tracker.close();
      bedWatcher?.close();
      objectDetector.close();
    },
  };
}
