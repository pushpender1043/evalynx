import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AI_DAILY_LIMIT,
  AI_MAX_QUESTION_COUNT,
  AI_MAX_SOURCE_TEXT_LENGTH,
  AiServiceError,
  type AiDifficultyChoice,
  type AiLanguage,
} from '../../lib/aiPolicy';
import { aiService } from '../../services/aiService';
import { isDemoModeActive, triggerDemoWriteGuard } from '../demo';
import { DEMO_AI_GENERATED_QUESTIONS } from '../demo/demoData';
import type { BuilderQuestion, QuestionType } from '../../types';
import {
  ClayBadge,
  ClayButton,
  ClayInput,
  Loader,
  Modal,
  Toggle,
} from '../../components/ui';
import { cn } from '../../lib/utils';

interface AiQuestionGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  professorId: string;
  defaultSubject: string;
  allowAiFeatures: boolean;
  startingOrder: number;
  onAddSelected: (questions: BuilderQuestion[]) => void;
}

const QUESTION_TYPE_OPTIONS: Array<{ value: QuestionType; label: string }> = [
  { value: 'mcq', label: 'MCQ' },
  { value: 'multi_select', label: 'Multiple-Correct' },
  { value: 'true_false', label: 'True / False' },
  { value: 'short_answer', label: 'Short Answer' },
  { value: 'long_answer', label: 'Long Answer' },
];

const LANGUAGE_OPTIONS: AiLanguage[] = ['English', 'Hindi', 'Hinglish'];
const DIFFICULTY_OPTIONS: Array<{ value: AiDifficultyChoice; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'mixed', label: 'Mixed' },
];

export function AiQuestionGeneratorModal({
  open,
  onClose,
  professorId,
  defaultSubject,
  allowAiFeatures,
  startingOrder,
  onAddSelected,
}: AiQuestionGeneratorModalProps) {
  const isDemo = isDemoModeActive();

  const [sourceText, setSourceText] = useState('');
  const [subject, setSubject] = useState(defaultSubject || '');
  const [difficulty, setDifficulty] = useState<AiDifficultyChoice>('mixed');
  const [count, setCount] = useState(5);
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>([
    'mcq',
    'true_false',
    'short_answer',
  ]);
  const [language, setLanguage] = useState<AiLanguage>('English');
  const [includeExplanation, setIncludeExplanation] = useState(true);

  const [usage, setUsage] = useState<{ used: number; limit: number }>({
    used: 0,
    limit: AI_DAILY_LIMIT,
  });
  const [generating, setGenerating] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [droppedNote, setDroppedNote] = useState<string | null>(null);

  const [previewItems, setPreviewItems] = useState<BuilderQuestion[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    if (defaultSubject && !subject) setSubject(defaultSubject);
    if (isDemo) {
      setPreviewItems(DEMO_AI_GENERATED_QUESTIONS.map((q) => ({ ...q, options: q.options.map((o) => ({ ...o })) })));
      setSelectedIds(new Set(DEMO_AI_GENERATED_QUESTIONS.map((q) => q.id)));
      setUsage({ used: 4, limit: AI_DAILY_LIMIT });
      setError(null);
      return;
    }
    void aiService.getDailyUsage(professorId).then(setUsage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, professorId, isDemo]);

  const toggleType = (type: QuestionType) => {
    setQuestionTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length === 1 ? prev : prev.filter((t) => t !== type);
      }
      return [...prev, type];
    });
  };

  const handleGenerate = async () => {
    if (isDemo) {
      triggerDemoWriteGuard('generate questions with AI');
      return;
    }
    setError(null);
    setDroppedNote(null);
    setGenerating(true);

    try {
      const result = await aiService.generateQuestions({
        professorId,
        allowAiFeatures,
        startingOrder,
        input: {
          sourceText,
          subject: subject.trim() || defaultSubject || 'General',
          difficulty,
          count,
          questionTypes,
          language,
          includeExplanation,
        },
      });
      setPreviewItems(result.questions);
      setSelectedIds(new Set(result.questions.map((q) => q.id)));
      if (result.droppedCount > 0) {
        setDroppedNote(
          `${result.droppedCount} malformed item(s) returned by the AI were filtered out automatically.`
        );
      }
      const nextUsage = await aiService.getDailyUsage(professorId);
      setUsage(nextUsage);
    } catch (err) {
      const aiErr =
        err instanceof AiServiceError
          ? err
          : new AiServiceError(
              'not_configured',
              'AI is not configured yet. Enable Firebase AI Logic in Firebase Console.'
            );
      setError({ code: aiErr.code, message: aiErr.message });
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerateOne = async (target: BuilderQuestion) => {
    if (isDemo) {
      triggerDemoWriteGuard('regenerate a question with AI');
      return;
    }
    setError(null);
    setRegeneratingId(target.id);
    try {
      const result = await aiService.generateQuestions({
        professorId,
        allowAiFeatures,
        startingOrder: target.order,
        input: {
          sourceText: sourceText.trim() || target.topic || target.prompt,
          subject: subject.trim() || defaultSubject || 'General',
          difficulty: target.difficulty,
          count: 1,
          questionTypes: [target.type],
          language,
          includeExplanation,
        },
      });
      const replacement = result.questions[0];
      if (replacement) {
        setPreviewItems((prev) =>
          prev.map((q) => (q.id === target.id ? { ...replacement, id: target.id, order: target.order } : q))
        );
      }
      const nextUsage = await aiService.getDailyUsage(professorId);
      setUsage(nextUsage);
    } catch (err) {
      const aiErr =
        err instanceof AiServiceError
          ? err
          : new AiServiceError('not_configured', 'Could not regenerate right now.');
      setError({ code: aiErr.code, message: aiErr.message });
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleDiscard = (id: string) => {
    setPreviewItems((prev) => prev.filter((q) => q.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleUpdatePreviewField = (
    id: string,
    patch: Partial<Pick<BuilderQuestion, 'prompt' | 'marks'>>
  ) => {
    setPreviewItems((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const handleAdd = () => {
    if (isDemo) {
      triggerDemoWriteGuard('add AI-generated questions to this test');
      return;
    }
    const chosen = previewItems
      .filter((q) => selectedIds.has(q.id))
      .map((q, idx) => ({
        ...q,
        order: startingOrder + idx,
      }));
    if (chosen.length === 0) return;
    onAddSelected(chosen);
    setPreviewItems([]);
    setSelectedIds(new Set());
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!generating && !regeneratingId) onClose();
      }}
      title="Generate Questions with AI"
      description="Draft structured questions for review. Nothing is saved until you click Add selected to test."
      maxWidthClass="max-w-3xl"
    >
      <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
        {/* Mandatory Review Notice + Usage Counter */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--accent-soft)] px-3.5 py-2 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--accent-primary)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            AI-generated. Review before publishing.
          </span>
          <span className="font-mono-tabular text-[11px] font-bold text-[var(--text-secondary)]">
            {isDemo ? 'Demo Sample · ' : ''}
            {usage.used} / {usage.limit} today
          </span>
        </div>

        {!allowAiFeatures && !isDemo && (
          <div className="clay-inset flex items-start gap-2.5 rounded-[16px] bg-[var(--semantic-amber-soft)] px-4 py-3 text-xs font-semibold text-[var(--semantic-amber-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>AI features are disabled for this test. Enable &ldquo;Allow AI features&rdquo; in Step 3 (Settings).</span>
          </div>
        )}

        {!aiService.isAvailable() && !isDemo && (
          <div className="clay-inset flex items-start gap-2.5 rounded-[16px] bg-[var(--semantic-amber-soft)] px-4 py-3 text-xs text-[var(--semantic-amber-text)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>AI is not configured yet.</strong> Connect Firebase and enable Firebase AI Logic (Gemini Developer API) in Firebase Console to generate questions.
            </span>
          </div>
        )}

        {/* Form */}
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="ai-source-text" className="font-semibold text-[var(--text-primary)]">
                Topic or pasted source notes
              </label>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                {sourceText.length} / {AI_MAX_SOURCE_TEXT_LENGTH}
              </span>
            </div>
            <textarea
              id="ai-source-text"
              rows={3}
              maxLength={AI_MAX_SOURCE_TEXT_LENGTH}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="e.g. Binary Search Trees, insertion/deletion complexity, AVL rotations — or paste lecture notes..."
              className="clay-inset w-full rounded-[16px] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <ClayInput
              label="Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Data Structures"
            />
            <ClayInput
              label={`Count (1–${AI_MAX_QUESTION_COUNT})`}
              type="number"
              min={1}
              max={AI_MAX_QUESTION_COUNT}
              value={String(count)}
              onChange={(e) =>
                setCount(Math.max(1, Math.min(AI_MAX_QUESTION_COUNT, Number(e.target.value) || 1)))
              }
            />
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Language
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {LANGUAGE_OPTIONS.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    className={cn(
                      'cursor-pointer rounded-[10px] px-2 py-2 text-[11px] font-bold transition-all',
                      language === lang
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'clay-surface-sm text-[var(--text-secondary)]'
                    )}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Difficulty
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {DIFFICULTY_OPTIONS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDifficulty(d.value)}
                    className={cn(
                      'cursor-pointer rounded-[10px] px-2 py-1.5 text-[11px] font-bold transition-all',
                      difficulty === d.value
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/40'
                        : 'clay-surface-sm text-[var(--text-secondary)]'
                    )}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-end pb-1">
              <Toggle
                checked={includeExplanation}
                onChange={setIncludeExplanation}
                label="Include explanation"
                description="Saved only to private answerKey"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[var(--text-primary)]">
              Question types
            </span>
            <div className="flex flex-wrap gap-2">
              {QUESTION_TYPE_OPTIONS.map((qt) => {
                const active = questionTypes.includes(qt.value);
                return (
                  <button
                    key={qt.value}
                    type="button"
                    onClick={() => toggleType(qt.value)}
                    className={cn(
                      'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all',
                      active
                        ? 'bg-[var(--accent-primary)] text-white shadow-[var(--shadow-clay-sm)]'
                        : 'clay-surface-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {qt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <ClayButton
              variant="primary"
              size="sm"
              loading={generating}
              disabled={(!isDemo && (!allowAiFeatures || !aiService.isAvailable() || sourceText.trim().length < 3))}
              leftIcon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleGenerate()}
            >
              Generate Preview
            </ClayButton>
          </div>
        </div>

        {/* Loading State (3-dot loader) */}
        {generating && (
          <div className="clay-inset flex flex-col items-center gap-3 rounded-[18px] py-8">
            <Loader size="md" />
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              Drafting structured questions...
            </p>
          </div>
        )}

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="clay-inset flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--semantic-coral-soft)] px-4 py-3 text-xs text-[var(--semantic-coral-text)]"
          >
            <span className="flex items-start gap-2 font-semibold">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {error.message}
            </span>
            {error.code !== 'disabled' && (
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => void handleGenerate()}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Retry
              </ClayButton>
            )}
          </div>
        )}

        {droppedNote && (
          <p className="text-[11px] font-medium text-[var(--semantic-amber-text)]">{droppedNote}</p>
        )}

        {/* Preview List */}
        {previewItems.length > 0 && !generating && (
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Preview ({selectedIds.size} of {previewItems.length} selected)
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">
                Edit, regenerate, or discard before adding
              </span>
            </div>

            <div className="space-y-3">
              {previewItems.map((q) => {
                const selected = selectedIds.has(q.id);
                const isRegen = regeneratingId === q.id;
                return (
                  <div
                    key={q.id}
                    className={cn(
                      'clay-inset space-y-2.5 rounded-[18px] p-4 transition-all',
                      selected && 'ring-2 ring-[var(--accent-primary)]/35'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => handleToggleSelect(q.id)}
                          className="h-4 w-4 accent-[var(--accent-primary)]"
                        />
                        <ClayBadge tone="purple">{q.type.replace('_', ' ')}</ClayBadge>
                        <ClayBadge tone="neutral">{q.difficulty}</ClayBadge>
                        {q.topic && <ClayBadge tone="neutral">{q.topic}</ClayBadge>}
                      </label>

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          aria-label="Question marks"
                          value={q.marks}
                          onChange={(e) =>
                            handleUpdatePreviewField(q.id, {
                              marks: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="clay-surface-sm w-16 rounded-[10px] px-2 py-1 text-center text-xs font-bold text-[var(--text-primary)]"
                        />
                        <span className="text-[11px] text-[var(--text-muted)]">pts</span>
                        <ClayButton
                          variant="ghost"
                          size="sm"
                          loading={isRegen}
                          onClick={() => void handleRegenerateOne(q)}
                          aria-label="Regenerate question"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </ClayButton>
                        <ClayButton
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDiscard(q.id)}
                          aria-label="Discard question"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--semantic-coral)]" aria-hidden="true" />
                        </ClayButton>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={q.prompt}
                      onChange={(e) => handleUpdatePreviewField(q.id, { prompt: e.target.value })}
                      className="clay-surface-sm w-full rounded-[12px] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]/40"
                    />

                    {q.options.length > 0 && (
                      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {q.options.map((opt) => {
                          const isCorrect = q.correctAnswers.includes(opt.id);
                          return (
                            <li
                              key={opt.id}
                              className={cn(
                                'flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[11px]',
                                isCorrect
                                  ? 'bg-[var(--semantic-mint-soft)] font-bold text-[var(--semantic-mint-text)]'
                                  : 'bg-[var(--bg-surface)]/70 text-[var(--text-secondary)]'
                              )}
                            >
                              {isCorrect && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                              <span>{opt.text}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {q.rubric && (
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-primary)]">Rubric:</strong> {q.rubric}
                      </p>
                    )}
                    {q.explanation && (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        <strong>Explanation (private key):</strong> {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <ClayButton variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </ClayButton>
              <ClayButton
                variant="navy"
                size="sm"
                disabled={selectedIds.size === 0}
                onClick={handleAdd}
                leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
              >
                Add selected to test ({selectedIds.size})
              </ClayButton>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
