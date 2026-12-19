import { useState } from 'react';
import { AlertCircle, Check, Sparkles, X } from 'lucide-react';
import { AI_MODEL_NAME, AiServiceError } from '../../lib/aiPolicy';
import { aiService } from '../../services/aiService';
import { isDemoModeActive, triggerDemoWriteGuard } from '../demo';
import { DEMO_AI_GRADING_SUGGESTION } from '../demo/demoData';
import type { AiGradeSuggestionMeta } from '../../types';
import { ClayBadge, ClayButton, Loader } from '../../components/ui';

interface AiGradingSuggestionPanelProps {
  professorId: string;
  allowAiFeatures: boolean;
  questionText: string;
  rubric?: string;
  maxMarks: number;
  studentAnswer: string;
  suggestion?: AiGradeSuggestionMeta;
  onSuggestionGenerated: (meta: AiGradeSuggestionMeta) => Promise<void> | void;
  onAcceptSuggestion: (marks: number, suggestedFeedback: string) => void;
  onBulkSuggest?: () => void;
  bulkRunning?: boolean;
  bulkProgressText?: string;
  onCancelBulk?: () => void;
}

export function AiGradingSuggestionPanel({
  professorId,
  allowAiFeatures,
  questionText,
  rubric,
  maxMarks,
  studentAnswer,
  suggestion,
  onSuggestionGenerated,
  onAcceptSuggestion,
  onBulkSuggest,
  bulkRunning = false,
  bulkProgressText,
  onCancelBulk,
}: AiGradingSuggestionPanelProps) {
  const isDemo = isDemoModeActive();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeSuggestion = suggestion ?? (isDemo ? DEMO_AI_GRADING_SUGGESTION : undefined);

  const handleSuggest = async () => {
    if (isDemo) {
      triggerDemoWriteGuard('suggest marks with AI');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await aiService.suggestGrade({
        professorId,
        allowAiFeatures,
        input: {
          questionText,
          rubric,
          maxMarks,
          studentAnswer,
        },
      });
      await onSuggestionGenerated({
        marks: res.suggestedMarks,
        reasoning: res.reasoning,
        confidence: res.confidence,
        model: res.model || AI_MODEL_NAME,
        suggestedAtMs: Date.now(),
      });
    } catch (err) {
      setError(
        err instanceof AiServiceError
          ? err.message
          : 'AI is not configured yet. Please verify Firebase AI Logic setup.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = () => {
    if (isDemo) {
      triggerDemoWriteGuard('accept an AI grading suggestion');
      return;
    }
    if (!activeSuggestion) return;
    onAcceptSuggestion(
      activeSuggestion.marks,
      activeSuggestion.reasoning.join(' ')
    );
  };

  if (!allowAiFeatures && !isDemo && !activeSuggestion) {
    return (
      <p className="text-[11px] text-[var(--text-muted)]">
        AI grading suggestions are disabled for this test.
      </p>
    );
  }

  return (
    <div className="clay-inset space-y-3 rounded-[18px] bg-[var(--accent-soft)]/35 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            type="button"
            variant="secondary"
            size="sm"
            loading={loading}
            disabled={(!isDemo && (!allowAiFeatures || !aiService.isAvailable())) || bulkRunning}
            leftIcon={<Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />}
            onClick={() => void handleSuggest()}
          >
            Suggest marks with AI
          </ClayButton>

          {onBulkSuggest && !bulkRunning && (
            <ClayButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={!isDemo && (!allowAiFeatures || !aiService.isAvailable())}
              onClick={() => {
                if (isDemo) {
                  triggerDemoWriteGuard('run bulk AI grading suggestions');
                  return;
                }
                onBulkSuggest();
              }}
            >
              Suggest for all pending
            </ClayButton>
          )}

          {bulkRunning && onCancelBulk && (
            <div className="flex items-center gap-2 text-xs text-[var(--accent-primary)]">
              <Loader size="sm" />
              <span className="font-semibold">{bulkProgressText || 'Processing...'}</span>
              <ClayButton
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onCancelBulk}
              >
                Cancel
              </ClayButton>
            </div>
          )}
        </div>

        <span className="text-[11px] text-[var(--text-muted)]">
          AI never finalizes grades · Question &amp; answer text only
        </span>
      </div>

      {!aiService.isAvailable() && !isDemo && (
        <p className="text-[11px] text-[var(--semantic-amber-text)]">
          AI is not configured yet. Enable Firebase AI Logic in Firebase Console to request suggestions.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] bg-[var(--semantic-coral-soft)] px-3 py-2 text-xs text-[var(--semantic-coral-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {activeSuggestion && (
        <div className="space-y-2 rounded-[14px] bg-[var(--bg-surface)]/80 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[var(--text-primary)] tabular-nums">
                AI Suggested: {activeSuggestion.marks} / {maxMarks} marks
              </span>
              <ClayBadge
                tone={
                  activeSuggestion.confidence === 'high'
                    ? 'mint'
                    : activeSuggestion.confidence === 'medium'
                      ? 'amber'
                      : 'neutral'
                }
              >
                {activeSuggestion.confidence} confidence
              </ClayBadge>
              {isDemo && !suggestion && <ClayBadge tone="purple">Demo Sample</ClayBadge>}
            </div>

            <ClayButton
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Check className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleAccept}
            >
              Accept
            </ClayButton>
          </div>

          <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)]">
            {activeSuggestion.reasoning.map((bullet, idx) => (
              <li key={idx}>{bullet}</li>
            ))}
          </ul>

          <p className="text-[10px] text-[var(--text-muted)]">
            Model: {activeSuggestion.model} · Edit marks manually anytime before clicking Save &amp; Publish.
          </p>
        </div>
      )}
    </div>
  );
}
