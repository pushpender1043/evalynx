import { useCallback, useEffect, useRef, useState } from 'react';
import {
  adaptDetectionIntervalMs,
  CAMERA_LOST_GRACE_MS,
  computeHeadPoseFromLandmarks,
  computeIrisGazeOffset,
  computeSnapshotQuota,
  createWebcamViolationStateMachine,
  DEFAULT_SNAPSHOT_RETENTION_DAYS,
  getWebcamThresholds,
  isFrameBlocked,
  MAX_SNAPSHOTS_PER_ATTEMPT,
  resolveWebcamMode,
} from '../../../lib/webcamPolicy';
import { VIOLATION_LABELS } from '../../../lib/proctoring';
import { attemptService } from '../../../services/attemptService';
import type {
  ProctoringPolicy,
  TestAttempt,
  ViolationSeverity,
  ViolationType,
} from '../../../types';
import { listenForTrackEnded, requestCameraStream, stopCameraStream } from './cameraStream';
import { closeFaceDetector, loadFaceDetector } from './faceDetectorLoader';
import { releaseFrameAnalyzer, sampleVideoBrightness } from './frameAnalyzer';
import { captureViolationSnapshot } from './snapshotCapture';
import type { WebcamStatusTone } from './WebcamSelfPreview';

interface UseWebcamMonitorParams {
  enabled: boolean;
  policy: ProctoringPolicy;
  attempt: TestAttempt | null;
  currentQuestionNumber: number;
  isSubmitting: boolean;
  onViolation: (
    type: ViolationType,
    severity: ViolationSeverity,
    details: string,
    snapshotId?: string
  ) => Promise<void> | void;
}

export interface WebcamMonitorState {
  stream: MediaStream | null;
  status: WebcamStatusTone;
  statusLabel: string;
  cameraLostOpen: boolean;
  graceSecondsRemaining: number;
  retryingCamera: boolean;
  retryCamera: () => Promise<void>;
  stopAll: () => void;
}

export function useWebcamMonitor({
  enabled,
  policy,
  attempt,
  currentQuestionNumber,
  isSubmitting,
  onViolation,
}: UseWebcamMonitorParams): WebcamMonitorState {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [status, setStatus] = useState<WebcamStatusTone>('loading');
  const [statusLabel, setStatusLabel] = useState('Starting camera...');
  const [cameraLostOpen, setCameraLostOpen] = useState(false);
  const [graceSecondsRemaining, setGraceSecondsRemaining] = useState(
    Math.ceil(CAMERA_LOST_GRACE_MS / 1000)
  );
  const [retryingCamera, setRetryingCamera] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const unsubTrackRef = useRef<() => void>(() => {});
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graceIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const intervalMsRef = useRef<number>(280);
  const lastVideoTimeRef = useRef<number>(-1);
  const snapshotCountRef = useRef<number>(0);
  const stoppedRef = useRef<boolean>(false);
  const questionNumberRef = useRef<number>(currentQuestionNumber);
  const attemptRef = useRef<TestAttempt | null>(attempt);
  const policyRef = useRef<ProctoringPolicy>(policy);
  const isSubmittingRef = useRef<boolean>(isSubmitting);
  const onViolationRef = useRef(onViolation);
  const cameraLostLoggedRef = useRef<boolean>(false);

  const thresholdsRef = useRef(getWebcamThresholds(policy.webcamSensitivity));
  const stateMachineRef = useRef(createWebcamViolationStateMachine(thresholdsRef.current));

  useEffect(() => {
    questionNumberRef.current = currentQuestionNumber;
  }, [currentQuestionNumber]);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  useEffect(() => {
    policyRef.current = policy;
    thresholdsRef.current = getWebcamThresholds(policy.webcamSensitivity);
  }, [policy]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  useEffect(() => {
    onViolationRef.current = onViolation;
  }, [onViolation]);

  const clearGraceTimer = useCallback(() => {
    if (graceIntervalRef.current !== null) {
      clearInterval(graceIntervalRef.current);
      graceIntervalRef.current = null;
    }
  }, []);

  const stopAll = useCallback(() => {
    stoppedRef.current = true;
    clearGraceTimer();
    if (loopTimerRef.current !== null) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    unsubTrackRef.current();
    unsubTrackRef.current = () => {};
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current = null;
    }
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    closeFaceDetector();
    releaseFrameAnalyzer();
  }, [clearGraceTimer]);

  const persistSnapshotIfAllowed = useCallback(
    async (type: ViolationType): Promise<string | undefined> => {
      const currentAttempt = attemptRef.current;
      const currentPolicy = policyRef.current;
      if (!currentAttempt || currentPolicy.saveSnapshots === false) return undefined;
      if (!computeSnapshotQuota(snapshotCountRef.current, MAX_SNAPSHOTS_PER_ATTEMPT).allowed) {
        return undefined;
      }
      const captured = captureViolationSnapshot(videoRef.current);
      if (!captured) return undefined;

      snapshotCountRef.current += 1;
      const retentionDays = Math.max(
        1,
        Math.min(365, currentPolicy.snapshotRetentionDays ?? DEFAULT_SNAPSHOT_RETENTION_DAYS)
      );
      try {
        return await attemptService.saveAttemptSnapshot({
          attemptId: currentAttempt.id,
          testId: currentAttempt.testId,
          studentId: currentAttempt.studentId,
          professorId: currentAttempt.professorId,
          violationType: type,
          label: VIOLATION_LABELS[type],
          dataUrl: captured.dataUrl,
          width: captured.width,
          height: captured.height,
          retentionDays,
        });
      } catch {
        return undefined;
      }
    },
    []
  );

  const handleTrackLost = useCallback(() => {
    if (stoppedRef.current || isSubmittingRef.current) return;
    setStatus('lost');
    setStatusLabel('Camera lost');
    setCameraLostOpen(true);
    cameraLostLoggedRef.current = false;

    const deadlineMs = Date.now() + CAMERA_LOST_GRACE_MS;
    setGraceSecondsRemaining(Math.ceil(CAMERA_LOST_GRACE_MS / 1000));
    clearGraceTimer();

    graceIntervalRef.current = setInterval(() => {
      const rem = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setGraceSecondsRemaining(rem);
      if (rem <= 0) {
        clearGraceTimer();
        if (!cameraLostLoggedRef.current && !stoppedRef.current && !isSubmittingRef.current) {
          cameraLostLoggedRef.current = true;
          void onViolationRef.current(
            'camera_lost',
            'medium',
            'Camera disconnected for more than the 15s grace period'
          );
        }
      }
    }, 500);
  }, [clearGraceTimer]);

  const attachStream = useCallback(
    async (nextStream: MediaStream) => {
      unsubTrackRef.current();
      stopCameraStream(streamRef.current);

      streamRef.current = nextStream;
      setStream(nextStream);

      if (!videoRef.current) {
        const vid = document.createElement('video');
        vid.muted = true;
        vid.playsInline = true;
        vid.autoplay = true;
        videoRef.current = vid;
      }
      videoRef.current.srcObject = nextStream;
      await videoRef.current.play().catch(() => {});

      unsubTrackRef.current = listenForTrackEnded(nextStream, handleTrackLost);
      clearGraceTimer();
      setCameraLostOpen(false);
      setStatus('ok');
      setStatusLabel('Camera active');
      stateMachineRef.current.reset();
    },
    [handleTrackLost, clearGraceTimer]
  );

  const retryCamera = useCallback(async () => {
    setRetryingCamera(true);
    try {
      const res = await requestCameraStream();
      if (res.stream) {
        await attachStream(res.stream);
      } else {
        setStatusLabel(res.errorMessage || 'Camera unavailable');
      }
    } finally {
      setRetryingCamera(false);
    }
  }, [attachStream]);

  // Immediately stop camera when submission starts
  useEffect(() => {
    if (isSubmitting) {
      stopAll();
    }
  }, [isSubmitting, stopAll]);

  // Main lifecycle: lazy-load detector, acquire stream, run adaptive 3–5 Hz detection loop
  useEffect(() => {
    if (!enabled || !attempt || attempt.status !== 'in_progress' || isSubmitting) {
      return;
    }

    stoppedRef.current = false;
    let detectorReady = false;
    let detectorRef: Awaited<ReturnType<typeof loadFaceDetector>> | null = null;

    const runDetectionStep = async () => {
      if (stoppedRef.current || isSubmittingRef.current) return;

      const video = videoRef.current;
      if (video && video.readyState >= 2 && detectorReady && detectorRef && !document.hidden) {
        const nowMs = Date.now();
        const brightness = sampleVideoBrightness(video);
        const startPerf = performance.now();

        let faceCount = 1;
        let headPose = null;
        let irisGaze = null;

        if (!brightness || !isFrameBlocked(brightness, thresholdsRef.current)) {
          if (video.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = video.currentTime;
            try {
              const result = detectorRef.detectForVideo(video, performance.now());
              const faces = result?.faceLandmarks ?? [];
              faceCount = faces.length;
              if (faceCount === 1 && faces[0]) {
                headPose = computeHeadPoseFromLandmarks(faces[0]);
                irisGaze = computeIrisGazeOffset(faces[0]);
              }
            } catch {
              // Skip frame safely on transient detector error
            }
          }
        } else {
          faceCount = 0;
        }

        const inferenceMs = performance.now() - startPerf;
        intervalMsRef.current = adaptDetectionIntervalMs(inferenceMs, intervalMsRef.current);

        if (brightness && isFrameBlocked(brightness, thresholdsRef.current)) {
          setStatus('warn');
          setStatusLabel('Camera blocked');
        } else if (faceCount === 0) {
          setStatus('warn');
          setStatusLabel('No face seen');
        } else if (faceCount > 1) {
          setStatus('warn');
          setStatusLabel('Multiple faces');
        } else {
          setStatus('ok');
          setStatusLabel('Face detected');
        }

        const events = stateMachineRef.current.evaluate({
          timestampMs: nowMs,
          faceCount,
          headPose,
          irisGaze,
          brightness,
        });

        for (const ev of events) {
          const snapshotId = await persistSnapshotIfAllowed(ev.type);
          if (!stoppedRef.current && !isSubmittingRef.current) {
            void onViolationRef.current(ev.type, ev.severity, ev.details, snapshotId);
          }
        }
      }

      if (!stoppedRef.current && !isSubmittingRef.current) {
        loopTimerRef.current = setTimeout(() => {
          void runDetectionStep();
        }, intervalMsRef.current);
      }
    };

    const boot = async () => {
      setStatus('loading');
      setStatusLabel('Preparing check...');

      const camRes = await requestCameraStream();
      if (stoppedRef.current) {
        stopCameraStream(camRes.stream);
        return;
      }

      if (!camRes.stream) {
        if (policyRef.current.webcamMode === 'optional') {
          setStatus('lost');
          setStatusLabel('Camera unavailable');
          void onViolationRef.current(
            'camera_unavailable',
            'low',
            camRes.errorMessage || 'Optional webcam could not be opened'
          );
          return;
        }
        handleTrackLost();
        return;
      }

      await attachStream(camRes.stream);

      try {
        detectorRef = await loadFaceDetector();
        if (stoppedRef.current) {
          closeFaceDetector();
          return;
        }
        detectorReady = true;
      } catch {
        setStatus('warn');
        setStatusLabel('Detector unavailable');
        if (resolveWebcamMode(policyRef.current) === 'optional') {
          void onViolationRef.current(
            'camera_unavailable',
            'low',
            'Face detector failed to load for optional webcam'
          );
        }
        return;
      }

      loopTimerRef.current = setTimeout(() => {
        void runDetectionStep();
      }, intervalMsRef.current);
    };

    void boot();

    const handlePageExit = () => {
      stopAll();
    };
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      stopAll();
    };
  }, [enabled, attempt, isSubmitting, attachStream, handleTrackLost, persistSnapshotIfAllowed, stopAll]);

  return {
    stream,
    status,
    statusLabel,
    cameraLostOpen,
    graceSecondsRemaining,
    retryingCamera,
    retryCamera,
    stopAll,
  };
}
