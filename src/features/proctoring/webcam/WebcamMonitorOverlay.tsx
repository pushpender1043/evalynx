import type { ProctoringPolicy, TestAttempt, ViolationSeverity, ViolationType } from '../../../types';
import { CameraLostModal } from './CameraLostModal';
import { useWebcamMonitor } from './useWebcamMonitor';
import { WebcamSelfPreview } from './WebcamSelfPreview';

interface WebcamMonitorOverlayProps {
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

/**
 * Self-contained lazy-loaded wrapper mounted inside StudentAttemptView ONLY
 * when webcam monitoring is enabled for that specific exam.
 */
export function WebcamMonitorOverlay({
  enabled,
  policy,
  attempt,
  currentQuestionNumber,
  isSubmitting,
  onViolation,
}: WebcamMonitorOverlayProps) {
  const webcam = useWebcamMonitor({
    enabled,
    policy,
    attempt,
    currentQuestionNumber,
    isSubmitting,
    onViolation,
  });

  if (!enabled || isSubmitting) return null;

  return (
    <>
      <WebcamSelfPreview
        stream={webcam.stream}
        status={webcam.status}
        statusLabel={webcam.statusLabel}
      />
      <CameraLostModal
        open={webcam.cameraLostOpen}
        secondsRemaining={webcam.graceSecondsRemaining}
        retrying={webcam.retryingCamera}
        onRetryCamera={() => void webcam.retryCamera()}
      />
    </>
  );
}
