import { EyeOff } from 'lucide-react';
import { ClayCard } from '../../components/ui';

interface FocusBlurOverlayProps {
  visible: boolean;
}

/**
 * Blurs exam content whenever the browser window loses focus during an active monitored session.
 */
export function FocusBlurOverlay({ visible }: FocusBlurOverlayProps) {
  if (!visible) return null;

  return (
    <div
      data-testid="focus-blur-overlay"
      role="alert"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--bg-canvas)]/75 p-6 backdrop-blur-xl transition-opacity duration-150"
    >
      <ClayCard className="w-full max-w-md space-y-3 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--semantic-amber-soft)] text-[var(--semantic-amber-text)]">
          <EyeOff className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
          Exam content hidden
        </h2>
        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          This window lost focus during a monitored session. Click back inside the exam window to
          continue. Focus changes are logged for your professor.
        </p>
      </ClayCard>
    </div>
  );
}
