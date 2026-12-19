/**
 * Browser camera stream acquisition and guaranteed cleanup utilities.
 * No video data is ever uploaded or recorded.
 */

export interface CameraStreamResult {
  stream: MediaStream | null;
  errorCode: 'unsupported' | 'permission_denied' | 'not_found' | 'in_use' | 'unknown' | null;
  errorMessage: string | null;
}

export async function requestCameraStream(): Promise<CameraStreamResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      stream: null,
      errorCode: 'unsupported',
      errorMessage: 'This browser does not support webcam access.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 480, max: 640 },
        height: { ideal: 360, max: 480 },
        frameRate: { ideal: 15, max: 24 },
      },
    });
    return { stream, errorCode: null, errorMessage: null };
  } catch (err) {
    const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        stream: null,
        errorCode: 'permission_denied',
        errorMessage: 'Camera permission was denied. Allow camera access in your browser settings.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        stream: null,
        errorCode: 'not_found',
        errorMessage: 'No camera device was found on this device.',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        stream: null,
        errorCode: 'in_use',
        errorMessage: 'Camera is currently in use by another app or tab.',
      };
    }
    return {
      stream: null,
      errorCode: 'unknown',
      errorMessage: 'Unable to access the camera right now.',
    };
  }
}

export function stopCameraStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    });
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Listens for unexpected camera track disconnects (unplug, permission revoke, OS stop).
 * Returns an unsubscribe cleanup function.
 */
export function listenForTrackEnded(
  stream: MediaStream | null | undefined,
  onEnded: () => void
): () => void {
  if (!stream) return () => {};
  const tracks = stream.getVideoTracks();
  const handleEnded = () => onEnded();
  tracks.forEach((track) => {
    track.addEventListener('ended', handleEnded);
  });
  return () => {
    tracks.forEach((track) => {
      track.removeEventListener('ended', handleEnded);
    });
  };
}
