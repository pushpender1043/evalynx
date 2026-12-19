import type {
  ProctoringPolicy,
  ViolationSeverity,
  ViolationType,
  WebcamMode,
  WebcamSensitivity,
} from '../types';

export const MAX_SNAPSHOTS_PER_ATTEMPT = 20;
export const SNAPSHOT_MAX_WIDTH = 320;
export const SNAPSHOT_JPEG_QUALITY = 0.5;
export const DEFAULT_SNAPSHOT_RETENTION_DAYS = 30;
export const CAMERA_LOST_GRACE_MS = 15_000;
export const WEBCAM_COOLDOWN_MS = 10_000;
export const LOOKING_AWAY_MEDIUM_DURATION_MS = 8_000;

export interface WebcamThresholds {
  noFaceDurationMs: number;
  multipleFacesDurationMs: number;
  lookingAwayDurationMs: number;
  cameraBlockedDurationMs: number;
  yawThresholdDeg: number;
  pitchThresholdDeg: number;
  gazeHorizontalThreshold: number;
  gazeVerticalThreshold: number;
  blockedBrightnessMax: number;
  blockedVarianceMax: number;
  cooldownMs: number;
}

export const WEBCAM_THRESHOLDS_BY_SENSITIVITY: Record<WebcamSensitivity, WebcamThresholds> = {
  relaxed: {
    noFaceDurationMs: 5_500,
    multipleFacesDurationMs: 2_500,
    lookingAwayDurationMs: 5_500,
    cameraBlockedDurationMs: 4_000,
    yawThresholdDeg: 35,
    pitchThresholdDeg: 28,
    gazeHorizontalThreshold: 0.28,
    gazeVerticalThreshold: 0.25,
    blockedBrightnessMax: 16,
    blockedVarianceMax: 10,
    cooldownMs: WEBCAM_COOLDOWN_MS,
  },
  normal: {
    noFaceDurationMs: 4_000,
    multipleFacesDurationMs: 2_000,
    lookingAwayDurationMs: 4_000,
    cameraBlockedDurationMs: 3_000,
    yawThresholdDeg: 28,
    pitchThresholdDeg: 22,
    gazeHorizontalThreshold: 0.22,
    gazeVerticalThreshold: 0.2,
    blockedBrightnessMax: 20,
    blockedVarianceMax: 12,
    cooldownMs: WEBCAM_COOLDOWN_MS,
  },
  strict: {
    noFaceDurationMs: 3_000,
    multipleFacesDurationMs: 1_500,
    lookingAwayDurationMs: 3_000,
    cameraBlockedDurationMs: 2_500,
    yawThresholdDeg: 22,
    pitchThresholdDeg: 17,
    gazeHorizontalThreshold: 0.17,
    gazeVerticalThreshold: 0.16,
    blockedBrightnessMax: 24,
    blockedVarianceMax: 15,
    cooldownMs: WEBCAM_COOLDOWN_MS,
  },
};

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HeadPoseEstimate {
  yawDeg: number;
  pitchDeg: number;
}

export interface IrisGazeOffset {
  horizontal: number;
  vertical: number;
}

export interface BrightnessStats {
  meanLuma: number;
  stdDevLuma: number;
}

export type WebcamViolationKind =
  | 'no_face'
  | 'multiple_faces'
  | 'looking_away'
  | 'camera_blocked';

export interface WebcamFrameObservation {
  timestampMs: number;
  faceCount: number;
  headPose?: HeadPoseEstimate | null;
  irisGaze?: IrisGazeOffset | null;
  brightness?: BrightnessStats | null;
}

export interface WebcamTriggerEvent {
  type: WebcamViolationKind;
  severity: ViolationSeverity;
  durationMs: number;
  details: string;
}

export function resolveWebcamMode(policy: Partial<ProctoringPolicy> | undefined): WebcamMode {
  if (!policy) return 'off';
  if (policy.webcamMode === 'required' || policy.webcamMode === 'optional' || policy.webcamMode === 'off') {
    return policy.webcamMode;
  }
  return policy.webcamEnabled ? 'optional' : 'off';
}

export function getWebcamThresholds(
  sensitivity: WebcamSensitivity | undefined
): WebcamThresholds {
  if (sensitivity === 'relaxed' || sensitivity === 'strict') {
    return WEBCAM_THRESHOLDS_BY_SENSITIVITY[sensitivity];
  }
  return WEBCAM_THRESHOLDS_BY_SENSITIVITY.normal;
}

export function isWebcamSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  );
}

export function computeSnapshotQuota(
  existingCount: number,
  maxAllowed: number = MAX_SNAPSHOTS_PER_ATTEMPT
): { allowed: boolean; remaining: number } {
  const safeCount = Math.max(0, existingCount);
  const remaining = Math.max(0, maxAllowed - safeCount);
  return { allowed: remaining > 0, remaining };
}

/**
 * Computes approximate frame luma mean and standard deviation from RGBA pixel data.
 */
export function evaluateFrameBrightnessStats(rgbaPixels: ArrayLike<number>): BrightnessStats {
  const totalPixels = Math.floor(rgbaPixels.length / 4);
  if (totalPixels <= 0) {
    return { meanLuma: 0, stdDevLuma: 0 };
  }

  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < totalPixels * 4; i += 4) {
    const r = rgbaPixels[i] ?? 0;
    const g = rgbaPixels[i + 1] ?? 0;
    const b = rgbaPixels[i + 2] ?? 0;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += luma;
    sumSq += luma * luma;
  }

  const meanLuma = sum / totalPixels;
  const variance = Math.max(0, sumSq / totalPixels - meanLuma * meanLuma);
  return {
    meanLuma: Math.round(meanLuma * 100) / 100,
    stdDevLuma: Math.round(Math.sqrt(variance) * 100) / 100,
  };
}

export function isFrameBlocked(stats: BrightnessStats, thresholds: WebcamThresholds): boolean {
  return stats.meanLuma <= thresholds.blockedBrightnessMax || stats.stdDevLuma <= thresholds.blockedVarianceMax;
}

/**
 * Estimates yaw and pitch degrees from key MediaPipe Face Landmarker points.
 */
export function computeHeadPoseFromLandmarks(
  landmarks: readonly LandmarkPoint[]
): HeadPoseEstimate | null {
  if (!landmarks || landmarks.length < 455) return null;
  const nose = landmarks[1];
  const leftCheek = landmarks[234];
  const rightCheek = landmarks[454];
  const forehead = landmarks[10];
  const chin = landmarks[152];
  if (!nose || !leftCheek || !rightCheek || !forehead || !chin) return null;

  const faceWidth = Math.max(0.001, Math.abs(rightCheek.x - leftCheek.x));
  const faceHeight = Math.max(0.001, Math.abs(chin.y - forehead.y));
  const horizontalMid = (leftCheek.x + rightCheek.x) / 2;
  const verticalMid = (forehead.y + chin.y) / 2;

  const yawNorm = (nose.x - horizontalMid) / (faceWidth / 2);
  const pitchNorm = (nose.y - verticalMid) / (faceHeight / 2);

  return {
    yawDeg: Math.round(yawNorm * 65 * 10) / 10,
    pitchDeg: Math.round(pitchNorm * 55 * 10) / 10,
  };
}

/**
 * Estimates normalized iris gaze offset relative to eye corners when iris landmarks (468, 473) exist.
 */
export function computeIrisGazeOffset(
  landmarks: readonly LandmarkPoint[]
): IrisGazeOffset | null {
  if (!landmarks || landmarks.length < 474) return null;
  const leftOuter = landmarks[33];
  const leftInner = landmarks[133];
  const leftTop = landmarks[159];
  const leftBottom = landmarks[145];
  const leftIris = landmarks[468];

  const rightInner = landmarks[362];
  const rightOuter = landmarks[263];
  const rightTop = landmarks[386];
  const rightBottom = landmarks[374];
  const rightIris = landmarks[473];

  if (
    !leftOuter || !leftInner || !leftTop || !leftBottom || !leftIris ||
    !rightInner || !rightOuter || !rightTop || !rightBottom || !rightIris
  ) {
    return null;
  }

  const leftW = Math.max(0.001, Math.abs(leftInner.x - leftOuter.x));
  const rightW = Math.max(0.001, Math.abs(rightOuter.x - rightInner.x));
  const leftH = Math.max(0.001, Math.abs(leftBottom.y - leftTop.y));
  const rightH = Math.max(0.001, Math.abs(rightBottom.y - rightTop.y));

  const leftHOffset = (leftIris.x - (leftOuter.x + leftInner.x) / 2) / leftW;
  const rightHOffset = (rightIris.x - (rightInner.x + rightOuter.x) / 2) / rightW;
  const leftVOffset = (leftIris.y - (leftTop.y + leftBottom.y) / 2) / leftH;
  const rightVOffset = (rightIris.y - (rightTop.y + rightBottom.y) / 2) / rightH;

  return {
    horizontal: Math.round(((leftHOffset + rightHOffset) / 2) * 1000) / 1000,
    vertical: Math.round(((leftVOffset + rightVOffset) / 2) * 1000) / 1000,
  };
}

export function isLookingAwayFrame(
  headPose: HeadPoseEstimate | null | undefined,
  irisGaze: IrisGazeOffset | null | undefined,
  thresholds: WebcamThresholds
): boolean {
  const poseAway = Boolean(
    headPose &&
      (Math.abs(headPose.yawDeg) > thresholds.yawThresholdDeg ||
        Math.abs(headPose.pitchDeg) > thresholds.pitchThresholdDeg)
  );
  // Check side gaze or downward gaze specifically
  const gazeAway = Boolean(
    irisGaze &&
      (Math.abs(irisGaze.horizontal) > thresholds.gazeHorizontalThreshold ||
        irisGaze.vertical > thresholds.gazeVerticalThreshold)
  );
  return poseAway || gazeAway;
}

export function getWebcamViolationSeverity(
  type: WebcamViolationKind,
  opts: { repeatCount?: number; durationMs?: number } = {}
): ViolationSeverity {
  if (type === 'multiple_faces') return 'high';
  if (type === 'camera_blocked') return 'medium';
  if (type === 'no_face') {
    return (opts.repeatCount ?? 1) >= 2 ? 'medium' : 'low';
  }
  if (type === 'looking_away') {
    return (opts.durationMs ?? 0) >= LOOKING_AWAY_MEDIUM_DURATION_MS ? 'medium' : 'low';
  }
  return 'low';
}

/**
 * Automatically throttles detection interval between 3–5 Hz (220–333ms) on fast devices
 * and up to 1000ms on slow devices so typing and timer never stutter.
 */
export function adaptDetectionIntervalMs(
  inferenceMs: number,
  currentIntervalMs: number = 250
): number {
  const clampedCurrent = Math.max(200, Math.min(1000, currentIntervalMs));
  if (inferenceMs > 180) {
    return Math.min(1000, Math.round(clampedCurrent * 1.4));
  }
  if (inferenceMs > 100) {
    return Math.min(600, Math.max(333, Math.round(clampedCurrent * 1.15)));
  }
  if (inferenceMs < 55) {
    return Math.max(220, Math.round(clampedCurrent * 0.9));
  }
  return clampedCurrent;
}

export function isWebcamViolationType(type: ViolationType): boolean {
  return (
    type === 'no_face' ||
    type === 'multiple_faces' ||
    type === 'looking_away' ||
    type === 'camera_blocked' ||
    type === 'camera_lost' ||
    type === 'camera_unavailable'
  );
}

/**
 * Pure stateful duration/cooldown state machine for webcam monitoring.
 * Zero DOM dependencies — fully unit-testable.
 */
export function createWebcamViolationStateMachine(thresholds: WebcamThresholds) {
  const activeSince: Partial<Record<WebcamViolationKind, number>> = {};
  const lastTriggeredAt: Partial<Record<WebcamViolationKind, number>> = {};
  const occurrenceCount: Record<WebcamViolationKind, number> = {
    no_face: 0,
    multiple_faces: 0,
    looking_away: 0,
    camera_blocked: 0,
  };

  function checkCondition(
    kind: WebcamViolationKind,
    active: boolean,
    nowMs: number,
    requiredDurationMs: number,
    buildDetails: (durationMs: number) => string
  ): WebcamTriggerEvent | null {
    if (!active) {
      delete activeSince[kind];
      return null;
    }

    const started = activeSince[kind] ?? nowMs;
    if (activeSince[kind] === undefined) {
      activeSince[kind] = started;
    }

    const durationMs = nowMs - started;
    if (durationMs < requiredDurationMs) {
      return null;
    }

    const lastAt = lastTriggeredAt[kind] ?? 0;
    if (lastAt > 0 && nowMs - lastAt < thresholds.cooldownMs) {
      return null;
    }

    lastTriggeredAt[kind] = nowMs;
    occurrenceCount[kind] += 1;

    return {
      type: kind,
      severity: getWebcamViolationSeverity(kind, {
        repeatCount: occurrenceCount[kind],
        durationMs,
      }),
      durationMs,
      details: buildDetails(durationMs),
    };
  }

  return {
    evaluate(obs: WebcamFrameObservation): WebcamTriggerEvent[] {
      const events: WebcamTriggerEvent[] = [];
      const blocked = Boolean(obs.brightness && isFrameBlocked(obs.brightness, thresholds));

      const blockedEvent = checkCondition(
        'camera_blocked',
        blocked,
        obs.timestampMs,
        thresholds.cameraBlockedDurationMs,
        (d) => `Camera view stayed dark or uniform for ${Math.round(d / 1000)}s`
      );
      if (blockedEvent) {
        // Avoid double-logging no_face while camera is covered
        delete activeSince.no_face;
        events.push(blockedEvent);
        return events;
      }

      if (blocked) {
        delete activeSince.no_face;
        delete activeSince.looking_away;
        delete activeSince.multiple_faces;
        return events;
      }

      const noFaceEvent = checkCondition(
        'no_face',
        obs.faceCount === 0,
        obs.timestampMs,
        thresholds.noFaceDurationMs,
        (d) => `No face detected in frame for ${Math.round(d / 1000)}s`
      );
      if (noFaceEvent) events.push(noFaceEvent);

      const multiFaceEvent = checkCondition(
        'multiple_faces',
        obs.faceCount > 1,
        obs.timestampMs,
        thresholds.multipleFacesDurationMs,
        (d) => `Suspected ${obs.faceCount} faces in frame for ${Math.round(d / 1000)}s`
      );
      if (multiFaceEvent) events.push(multiFaceEvent);

      const lookingAway =
        obs.faceCount === 1 && isLookingAwayFrame(obs.headPose, obs.irisGaze, thresholds);
      const lookingAwayEvent = checkCondition(
        'looking_away',
        lookingAway,
        obs.timestampMs,
        thresholds.lookingAwayDurationMs,
        (d) => `Suspected looking away continuously for ${Math.round(d / 1000)}s`
      );
      if (lookingAwayEvent) events.push(lookingAwayEvent);

      return events;
    },

    reset(): void {
      delete activeSince.no_face;
      delete activeSince.multiple_faces;
      delete activeSince.looking_away;
      delete activeSince.camera_blocked;
    },
  };
}
