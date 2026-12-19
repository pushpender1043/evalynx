import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, ShieldCheck, Smartphone } from 'lucide-react';
import {
  DEFAULT_SNAPSHOT_RETENTION_DAYS,
  isWebcamSupported,
  MAX_SNAPSHOTS_PER_ATTEMPT,
  resolveWebcamMode,
} from '../../../lib/webcamPolicy';
import { ClayBadge, ClayButton, ClayCard } from '../../../components/ui';
import type { ProctoringPolicy } from '../../../types';
import { requestCameraStream, stopCameraStream } from './cameraStream';
import { closeFaceDetector, loadFaceDetector } from './faceDetectorLoader';

export interface CameraCheckReadiness {
  ready: boolean;
  unavailableOptional: boolean;
  reason?: string;
}

interface PreExamCameraCheckCardProps {
  policy: ProctoringPolicy;
  isDemoMode?: boolean;
  onReadinessChange: (state: CameraCheckReadiness) => void;
}

export function PreExamCameraCheckCard({
  policy,
  isDemoMode = false,
  onReadinessChange,
}: PreExamCameraCheckCardProps) {
  const mode = resolveWebcamMode(policy);
  const required = mode === 'required';
  const retentionDays = policy.snapshotRetentionDays ?? DEFAULT_SNAPSHOT_RETENTION_DAYS;
  const saveSnapshots = policy.saveSnapshots !== false;
  const supported = isWebcamSupported();

  const [checking, setChecking] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    isDemoMode
      ? 'Demo preview only — webcam access is disabled in demo mode.'
      : 'Click "Enable & Check Camera" to verify lighting and face framing.'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detectorFailed, setDetectorFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);

  const clearPollTimer = () => {
    if (pollRef.current !== null) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  };

  const releaseAll = () => {
    clearPollTimer();
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    closeFaceDetector();
  };

  useEffect(() => {
    unmountedRef.current = false;
    if (isDemoMode) {
      onReadinessChange({ ready: true, unavailableOptional: false });
      return;
    }
    if (!supported) {
      if (required) {
        onReadinessChange({
          ready: false,
          unavailableOptional: false,
          reason: 'Browser does not support webcam access.',
        });
      } else {
        onReadinessChange({
          ready: true,
          unavailableOptional: true,
          reason: 'Browser does not support webcam access.',
        });
      }
      return;
    }
    onReadinessChange({
      ready: !required,
      unavailableOptional: false,
    });
    return () => {
      unmountedRef.current = true;
      releaseAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, required, supported]);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => {});
    }
  }, [stream]);

  const loadAndPollDetector = async (manualRetry: boolean) => {
    clearPollTimer();
    setDetectorFailed(false);
    setErrorMsg(null);
    setFaceDetected(false);
    setStatusMessage('Loading on-device face detector...');

    let detector;
    try {
      detector = await loadFaceDetector({ manualRetry });
      if (unmountedRef.current) {
        releaseAll();
        return;
      }
    } catch (err) {
      if (unmountedRef.current) return;
      const friendly =
        err instanceof Error && err.message
          ? err.message
          : 'Could not load the on-device face detector. Please retry.';
      setChecking(false);
      setDetectorFailed(true);
      setErrorMsg(friendly);
      setStatusMessage(
        required
          ? 'Face detector is required to start this exam.'
          : 'You can continue without face detection; camera unavailable will be logged.'
      );
      onReadinessChange({
        ready: !required,
        unavailableOptional: !required,
        reason: 'Face detector failed to load',
      });
      return;
    }

    setChecking(false);
    setDetectorFailed(false);
    setStatusMessage('Face the camera, good lighting, only you in frame.');

    const tick = () => {
      if (unmountedRef.current || !videoRef.current) return;
      if (videoRef.current.readyState >= 2) {
        try {
          const result = detector.detectForVideo(videoRef.current, performance.now());
          const count = result?.faceLandmarks?.length ?? 0;
          if (count === 1) {
            setFaceDetected(true);
            setStatusMessage('Face detected — you are ready to begin.');
            onReadinessChange({ ready: true, unavailableOptional: false });
          } else if (count > 1) {
            setFaceDetected(false);
            setStatusMessage('More than one face detected. Ensure only you are in frame.');
            onReadinessChange({ ready: !required, unavailableOptional: false });
          } else {
            setFaceDetected(false);
            setStatusMessage('No face detected yet. Center your face with good lighting.');
            onReadinessChange({ ready: !required, unavailableOptional: false });
          }
        } catch {
          // Continue polling gently
        }
      }
      pollRef.current = setTimeout(tick, 320);
    };

    pollRef.current = setTimeout(tick, 300);
  };

  const handleStartCheck = async () => {
    if (isDemoMode) return;
    setChecking(true);
    setErrorMsg(null);
    setDetectorFailed(false);
    setFaceDetected(false);

    if (streamRef.current && detectorFailed) {
      await loadAndPollDetector(true);
      return;
    }

    setStatusMessage('Requesting camera permission...');

    const res = await requestCameraStream();
    if (unmountedRef.current) {
      stopCameraStream(res.stream);
      return;
    }

    if (!res.stream) {
      setChecking(false);
      setErrorMsg(res.errorMessage || 'Unable to open camera.');
      setStatusMessage(
        required
          ? 'Camera is required to start this exam.'
          : 'You can continue without a camera; this will be noted as unavailable.'
      );
      onReadinessChange({
        ready: !required,
        unavailableOptional: !required,
        reason: res.errorMessage || 'Camera unavailable',
      });
      return;
    }

    streamRef.current = res.stream;
    setStream(res.stream);
    await loadAndPollDetector(detectorFailed);
  };

  return (
    <ClayCard className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="clay-surface-sm flex h-10 w-10 items-center justify-center text-[var(--accent-primary)]">
            <Camera className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Pre-Exam Camera Check
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              On-device face framing check ({required ? 'Required' : 'Optional'})
            </p>
          </div>
        </div>
        <ClayBadge tone={faceDetected ? 'mint' : required ? 'purple' : 'neutral'}>
          {isDemoMode
            ? 'Demo Sample'
            : faceDetected
              ? 'Face detected'
              : required
                ? 'Camera required'
                : 'Optional'}
        </ClayBadge>
      </div>

      {!supported && !isDemoMode && (
        <div className="clay-inset flex items-start gap-2.5 rounded-[18px] bg-[var(--semantic-amber-soft)] px-4 py-3 text-xs text-[var(--semantic-amber-text)]">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            This browser or mobile device does not support webcam proctoring.{' '}
            {required
              ? 'Please open this exam on a supported desktop browser with a camera.'
              : 'You may continue; the exam will record camera unavailable.'}
          </p>
        </div>
      )}

      {/* Preview + Instructions */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <div className="sm:col-span-5">
          <div className="clay-inset relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[18px] bg-[var(--bg-surface-muted)]">
            {stream ? (
              <video
                ref={videoRef}
                muted
                playsInline
                autoPlay
                className="h-full w-full -scale-x-100 object-cover"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 text-center text-xs text-[var(--text-muted)]">
                <Camera className="h-7 w-7 opacity-60" aria-hidden="true" />
                <span>{isDemoMode ? 'Sample camera preview (disabled in demo)' : 'Camera preview'}</span>
              </div>
            )}
            {faceDetected && (
              <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-[var(--semantic-mint-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--semantic-mint-text)]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Ready
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 sm:col-span-7">
          <div className="space-y-2 text-xs text-[var(--text-secondary)]">
            <p className="font-bold text-[var(--text-primary)]">
              Face the camera, good lighting, only you in frame.
            </p>
            <p className={faceDetected ? 'font-semibold text-[var(--semantic-mint-text)]' : ''}>
              {statusMessage}
            </p>
            {errorMsg && (
              <p className="flex items-start gap-1.5 font-semibold text-[var(--semantic-coral-text)]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </p>
            )}
          </div>

          {!isDemoMode && supported && (
            <div>
              <ClayButton
                type="button"
                variant={faceDetected ? 'secondary' : 'primary'}
                size="sm"
                loading={checking}
                leftIcon={
                  faceDetected ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--semantic-mint)]" aria-hidden="true" />
                  ) : (
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  )
                }
                onClick={() => void handleStartCheck()}
              >
                {detectorFailed ? 'Retry' : stream ? 'Re-check Camera' : 'Enable & Check Camera'}
              </ClayButton>
            </div>
          )}
        </div>
      </div>

      {/* Honest Privacy Disclosure */}
      <div className="clay-inset space-y-1.5 rounded-[18px] p-4 text-[11px] leading-relaxed text-[var(--text-secondary)]">
        <p className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--semantic-mint)]" aria-hidden="true" />
          Privacy &amp; On-Device Processing Notice
        </p>
        <p>
          <strong>What is analysed:</strong> Face count, approximate head direction, eye gaze, and
          frame brightness run 100% on your device. No continuous video stream is ever uploaded or
          recorded, and no identity verification (face matching) is performed.
        </p>
        <p>
          <strong>What is stored:</strong> Only timestamped monitoring events
          {saveSnapshots
            ? ` and optional low-resolution JPEG snapshots (max 320px wide, max ${MAX_SNAPSHOTS_PER_ATTEMPT} per attempt) captured only when an event occurs.`
            : ' (snapshot saving is turned off for this test).'}
        </p>
        <p>
          <strong>Who can see it &amp; deletion:</strong> Only the professor who owns this test can
          view these events/snapshots. Snapshots are scheduled for deletion after{' '}
          <strong>{retentionDays} days</strong>.
        </p>
      </div>
    </ClayCard>
  );
}
