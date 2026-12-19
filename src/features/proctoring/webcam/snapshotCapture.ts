import { SNAPSHOT_JPEG_QUALITY, SNAPSHOT_MAX_WIDTH } from '../../../lib/webcamPolicy';

export interface CapturedSnapshot {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Captures a single low-resolution compressed JPEG snapshot ONLY when a violation occurs.
 * Never records or streams video.
 */
export function captureViolationSnapshot(
  video: HTMLVideoElement | null,
  maxWidth: number = SNAPSHOT_MAX_WIDTH,
  quality: number = SNAPSHOT_JPEG_QUALITY
): CapturedSnapshot | null {
  if (
    typeof document === 'undefined' ||
    !video ||
    video.readyState < 2 ||
    video.videoWidth <= 0 ||
    video.videoHeight <= 0
  ) {
    return null;
  }

  const scale = Math.min(1, maxWidth / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    canvas.width = 0;
    canvas.height = 0;
    if (!dataUrl || !dataUrl.startsWith('data:image/jpeg')) return null;
    return { dataUrl, width, height };
  } catch {
    return null;
  }
}
