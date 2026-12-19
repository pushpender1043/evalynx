import type { FaceLandmarker } from '@mediapipe/tasks-vision';

const MEDIAPIPE_WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let cachedDetector: FaceLandmarker | null = null;
let loadingPromise: Promise<FaceLandmarker> | null = null;

/**
 * Lazily loads MediaPipe Face Landmarker WASM + model ONLY when a test uses webcam monitoring.
 * Runs 100% on-device in the browser.
 */
export async function loadFaceDetector(): Promise<FaceLandmarker> {
  if (cachedDetector) return cachedDetector;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const { FaceLandmarker: FaceLandmarkerCtor, FilesetResolver } = await import(
      '@mediapipe/tasks-vision'
    );
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN);

    let instance: FaceLandmarker;
    try {
      instance = await FaceLandmarkerCtor.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numFaces: 3,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
      });
    } catch {
      // Fallback cleanly to CPU delegate if WebGL/GPU delegate is unavailable
      instance = await FaceLandmarkerCtor.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numFaces: 3,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false,
      });
    }

    cachedDetector = instance;
    return instance;
  })();

  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

export function closeFaceDetector(): void {
  if (cachedDetector) {
    try {
      cachedDetector.close();
    } catch {
      // Ignore close errors
    }
    cachedDetector = null;
  }
  loadingPromise = null;
}
