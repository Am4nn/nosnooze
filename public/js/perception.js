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
const HAVE_CURRENT_DATA = 2;
// A model's first run builds its GPU programs and takes seconds, longer than the alarm lets the camera go without a frame,
// so each runs once on a blank picture while loading, stamped before any frame.
const WARM_UP_PICTURE = new ImageData(64, 64);
const WARM_UP_AT_MS = 0;
// Served only when the downloaded file is the expected one.
const YOLO_MODEL_URL = '/api/models/pose';

async function createWithFallback(create, modelAssetPath) {
  try {
    return await create({ modelAssetPath, delegate: 'GPU' });
  } catch (gpuError) {
    // Surfaced so a real failure (a missing model, say) is not mistaken for a mere lack of GPU.
    console.warn(`GPU delegate failed for ${modelAssetPath}, using CPU:`, gpuError);
    return create({ modelAssetPath, delegate: 'CPU' });
  }
}

// A run takes longer than a frame and cannot be waited for inside one, so each call starts the next run once the last
// has finished and returns the newest poses, a frame or so behind.
function yoloTracker(yolo) {
  let latest = [];
  let running = null;
  return {
    engine: `yolo11-${yolo.backend}`,
    poses(video) {
      running ??= yolo
        .estimate(video, video.videoWidth, video.videoHeight)
        .then(
          (poses) => (latest = poses),
          (error) => {
            // Old poses must not stand in for a frame that could not be read.
            latest = [];
            console.warn('YOLO11 pose run failed:', error);
          },
        )
        .finally(() => (running = null));
      return latest;
    },
    // A run still under way finishes before its session goes.
    close: () => (running ?? Promise.resolve()).then(() => yolo.close()),
  };
}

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
  return { engine: 'mediapipe', poses: (video, timestamp) => landmarker.detectForVideo(video, timestamp).landmarks, close: () => landmarker.close() };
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

export async function createPerception(video) {
  const fileset = await FilesetResolver.forVisionTasks('/vendor/wasm');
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
    detect(nowMs) {
      if (video.readyState < HAVE_CURRENT_DATA || video.videoWidth === 0) return { poses: [], objects: [], bedPoses: [] };
      // VIDEO mode throws unless timestamps strictly increase.
      const timestamp = Math.max(nowMs, lastTimestamp + 1);
      lastTimestamp = timestamp;
      const poses = tracker.poses(video, timestamp);
      if (timestamp - lastObjectsAt >= OBJECT_INTERVAL_MS) {
        lastObjectsAt = timestamp;
        objects = objectDetector.detectForVideo(video, timestamp).detections.map(({ categories, boundingBox }) => ({
          label: categories[0].categoryName,
          score: categories[0].score,
          box: {
            x: boundingBox.originX / video.videoWidth,
            y: boundingBox.originY / video.videoHeight,
            w: boundingBox.width / video.videoWidth,
            h: boundingBox.height / video.videoHeight,
          },
        }));
      }
      // Half an interval after the objects, so the two never slow down the same frame.
      if (bedWatcher && timestamp - lastBedPosesAt >= OBJECT_INTERVAL_MS && timestamp - lastObjectsAt >= OBJECT_INTERVAL_MS / 2) {
        lastBedPosesAt = timestamp;
        bedPoses = bedWatcher.poses(video, timestamp);
      }
      return { poses, objects, bedPoses };
    },
    close() {
      tracker.close();
      bedWatcher?.close();
      objectDetector.close();
    },
  };
}
