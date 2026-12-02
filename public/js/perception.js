import { FilesetResolver, ObjectDetector, PoseLandmarker } from '/vendor/vision_bundle.mjs';

const OBJECT_INTERVAL_MS = 500;
const MAX_POSES = 2;
// Measured on photos of the room with nobody in it: at the default 0.5 the model found a body in an empty chair in 7 of
// 7 and on a rumpled bed in 3 of 6; at 0.7, in 1 of 7 and 1 of 6. Someone standing behind the chair was found in 5 of 5
// either way, and the full and heavy models did no better.
const MIN_POSE_CONFIDENCE = 0.7;
const MIN_OBJECT_SCORE = 0.3;
const HAVE_CURRENT_DATA = 2;

async function createWithFallback(create, modelAssetPath) {
  try {
    return await create({ modelAssetPath, delegate: 'GPU' });
  } catch (gpuError) {
    // Surfaced so a real failure (a missing model, say) is not mistaken for a mere lack of GPU.
    console.warn(`GPU delegate failed for ${modelAssetPath}, using CPU:`, gpuError);
    return create({ modelAssetPath, delegate: 'CPU' });
  }
}

export async function createPerception(video) {
  const fileset = await FilesetResolver.forVisionTasks('/vendor/wasm');
  const poseLandmarker = await createWithFallback(
    (baseOptions) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions,
        runningMode: 'VIDEO',
        numPoses: MAX_POSES,
        minPoseDetectionConfidence: MIN_POSE_CONFIDENCE,
        minPosePresenceConfidence: MIN_POSE_CONFIDENCE,
        minTrackingConfidence: MIN_POSE_CONFIDENCE,
      }),
    '/vendor/pose_landmarker_lite.task',
  );
  const objectDetector = await createWithFallback(
    (baseOptions) => ObjectDetector.createFromOptions(fileset, { baseOptions, runningMode: 'VIDEO', scoreThreshold: MIN_OBJECT_SCORE }),
    '/vendor/efficientdet_lite0.tflite',
  );

  let objects = [];
  let lastObjectsAt = -Infinity;
  let lastTimestamp = -Infinity;

  return {
    detect(nowMs) {
      if (video.readyState < HAVE_CURRENT_DATA || video.videoWidth === 0) return { poses: [], objects: [] };
      // VIDEO mode throws unless timestamps strictly increase.
      const timestamp = Math.max(nowMs, lastTimestamp + 1);
      lastTimestamp = timestamp;
      const poses = poseLandmarker.detectForVideo(video, timestamp).landmarks;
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
      return { poses, objects };
    },
    close() {
      poseLandmarker.close();
      objectDetector.close();
    },
  };
}
