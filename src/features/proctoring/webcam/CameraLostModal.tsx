import { VideoOff, RefreshCw } from 'lucide-react';
import { ClayButton, Modal } from '../../../components/ui';

interface CameraLostModalProps {
  open: boolean;
  secondsRemaining: number;
  retrying: boolean;
  onRetryCamera: () => void;
}

export function CameraLostModal({
  open,
  secondsRemaining,
  retrying,
  onRetryCamera,
}: CameraLostModalProps) {
  return (
    <Modal
      open={open}
      onClose={() => {
        // Intentionally blocks dismissal until camera resumes or grace period expires
      }}
      title="Turn your camera back on to continue"
      description="Your camera feed was interrupted. Reconnect within the grace period so it is not recorded as a monitoring event."
    >
      <div className="space-y-4">
        <div className="clay-inset flex items-center gap-3 rounded-[18px] bg-[var(--semantic-amber-soft)] px-4 py-3.5 text-[var(--semantic-amber-text)]">
          <VideoOff className="h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold">Grace period remaining: {secondsRemaining}s</p>
            <p className="mt-0.5">
              Check your webcam cable, privacy shutter, or browser camera permission.
            </p>
          </div>
        </div>

        <div className="flex justify-end">
          <ClayButton
            variant="primary"
            size="sm"
            loading={retrying}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onRetryCamera}
          >
            Turn camera back on
          </ClayButton>
        </div>
      </div>
    </Modal>
  );
}
