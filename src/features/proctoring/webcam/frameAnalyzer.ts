import {
  evaluateFrameBrightnessStats,
  type BrightnessStats,
} from '../../../lib/webcamPolicy';

const SAMPLE_WIDTH = 64;
const SAMPLE_HEIGHT = 48;

let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

function getScratchContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = SAMPLE_WIDTH;
    scratchCanvas.height = SAMPLE_HEIGHT;
    scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  }
  return scratchCtx;
}

/**
 * Samples brightness/uniformity on a tiny 64x48 offscreen canvas for covered-lens detection.
 */
export function sampleVideoBrightness(video: HTMLVideoElement): BrightnessStats | null {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  const ctx = getScratchContext();
  if (!ctx) return null;

  try {
    ctx.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    const imageData = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    return evaluateFrameBrightnessStats(imageData.data);
  } catch {
    return null;
  }
}

export function releaseFrameAnalyzer(): void {
  if (scratchCanvas) {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
    scratchCanvas = null;
    scratchCtx = null;
  }
}
