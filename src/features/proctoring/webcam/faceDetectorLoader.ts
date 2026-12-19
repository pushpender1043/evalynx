import type { FaceLandmarker } from '@mediapipe/tasks-vision';

const MAX_AUTO_ATTEMPTS = 2;
const RETRY_DELAY_MS = 350;
const FRIENDLY_DETECTOR_ERROR =
  'Could not load the on-device face detector. Please retry.';

function withBaseUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedPath}`;
}

const MEDIAPIPE_WASM_PATH = withBaseUrl('mediapipe/wasm');
const FACE_LANDMARKER_MODEL_PATH = withBaseUrl('mediapipe/models/face_landmarker.task');

let cachedDetector: FaceLandmarker | null = null;
let loadingPromise: Promise<FaceLandmarker> | null = null;
let autoLoadExhausted = false;

function logDevError(stage: string, err: unknown): void {
  if (!import.meta.env.DEV) return;
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[faceDetectorLoader] ${stage}: ${message}`, err);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createDetectorOnce(): Promise<FaceLandmarker> {
  const { FaceLandmarker: FaceLandmarkerCtor, FilesetResolver } = await import(
    '@mediapipe/tasks-vision'
  );
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);

  try {
    return await FaceLandmarkerCtor.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_PATH,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numFaces: 3,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
  } catch (gpuErr) {
    logDevError('GPU delegate failed, falling back to CPU', gpuErr);
    return await FaceLandmarkerCtor.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_PATH,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numFaces: 3,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
  }
}

export interface LoadFaceDetectorOptions {
  /** Pass true when triggered by an explicit user "Retry" button click. */
  manualRetry?: boolean;
}

/**
 * Lazily loads MediaPipe Face Landmarker from same-origin assets under /mediapipe/.
 * - Tries GPU delegate first, then falls back to CPU automatically.
 * - Retries at most 2 times automatically, then stops (never loops).
 */
export async function loadFaceDetector(
  options: LoadFaceDetectorOptions = {}
): Promise<FaceLandmarker> {
  if (cachedDetector) return cachedDetector;
  if (loadingPromise) return loadingPromise;

  if (autoLoadExhausted && !options.manualRetry) {
    throw new Error(FRIENDLY_DETECTOR_ERROR);
  }

  const maxAttempts = options.manualRetry ? 1 : MAX_AUTO_ATTEMPTS;

  loadingPromise = (async () => {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const instance = await createDetectorOnce();
        cachedDetector = instance;
        autoLoadExhausted = false;
        return instance;
      } catch (err) {
        lastError = err;
        logDevError(`Load attempt ${attempt}/${maxAttempts} failed`, err);
        if (attempt < maxAttempts) {
          await delay(RETRY_DELAY_MS);
        }
      }
    }

    autoLoadExhausted = true;
    logDevError('All attempts exhausted', lastError);
    throw new Error(FRIENDLY_DETECTOR_ERROR);
  })();

  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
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
