import { useEffect, useState } from 'react';
import { AlertCircle, Check, Plus, X } from 'lucide-react';
import type { DifficultyLevel, QuestionBankItem, QuestionOption } from '../../types';
import { validateBankQuestionDraft } from '../../lib/questionBank';
import { cn } from '../../lib/utils';
import { ClayBadge, ClayButton, ClayInput, Modal } from '../../components/ui';

export interface BankQuestionDraft {
  subject: string;
  topic: string;
  type: QuestionBankItem['type'];
  difficulty: DifficultyLevel;
  prompt: string;
  options: QuestionOption[];
  correctAnswers: string[];
  marks: number;
  negativeMarks: number;
  explanation: string;
  rubric: string;
}

interface BankQuestionFormModalProps {
  open: boolean;
  onClose: () => void;
  initialItem: QuestionBankItem | null;
  saving: boolean;
  onSave: (draft: BankQuestionDraft) => Promise<void>;
}

const QUESTION_TYPES: Array<{ value: QuestionBankItem['type']; label: string }> = [
  { value: 'mcq', label: 'MCQ (Single)' },
  { value: 'multi_select', label: 'Multiple-Correct' },
  { value: 'true_false', label: 'True / False' },
  { value: 'short_answer', label: 'Short Answer' },
  { value: 'long_answer', label: 'Long Answer' },
];

const DIFFICULTIES: DifficultyLevel[] = ['easy', 'medium', 'hard'];

function buildInitialDraft(item: QuestionBankItem | null): BankQuestionDraft {
  if (item) {
    return {
      subject: item.subject,
      topic: item.topic,
      type: item.type,
      difficulty: item.difficulty,
      prompt: item.prompt,
      options: item.options.map((o) => ({ ...o })),
      correctAnswers: [...item.correctAnswers],
      marks: item.marks,
      negativeMarks: item.negativeMarks,
      explanation: item.explanation || '',
      rubric: item.rubric || '',
    };
  }
  const ts = Date.now();
  return {
    subject: '',
    topic: '',
    type: 'mcq',
    difficulty: 'medium',
    prompt: '',
    options: [
      { id: `opt-${ts}-a`, text: '' },
      { id: `opt-${ts}-b`, text: '' },
      { id: `opt-${ts}-c`, text: '' },
      { id: `opt-${ts}-d`, text: '' },
    ],
    correctAnswers: [],
    marks: 2,
    negativeMarks: 0,
    explanation: '',
    rubric: '',
  };
}

export function BankQuestionFormModal({
  open,
  onClose,
  initialItem,
  saving,
  onSave,
}: BankQuestionFormModalProps) {
  const [draft, setDraft] = useState<BankQuestionDraft>(() => buildInitialDraft(initialItem));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(buildInitialDraft(initialItem));
      setError(null);
    }
  }, [open, initialItem]);

  const isObjective =
    draft.type === 'mcq' || draft.type === 'multi_select' || draft.type === 'true_false';

  const handleTypeChange = (nextType: QuestionBankItem['type']) => {
    if (nextType === draft.type) return;
    if (nextType === 'true_false') {
      setDraft((d) => ({
        ...d,
        type: nextType,
        options: [
          { id: 'opt-true', text: 'True' },
          { id: 'opt-false', text: 'False' },
        ],
        correctAnswers: ['opt-true'],
      }));
      return;
    }
    if (nextType === 'short_answer' || nextType === 'long_answer') {
      setDraft((d) => ({
        ...d,
        type: nextType,
        options: [],
        correctAnswers: [],
        negativeMarks: 0,
      }));
      return;
    }
    const ts = Date.now();
    setDraft((d) => {
      const nextOptions =
        d.options.length >= 2 && d.type !== 'true_false'
          ? d.options
          : [
              { id: `opt-${ts}-a`, text: '' },
              { id: `opt-${ts}-b`, text: '' },
              { id: `opt-${ts}-c`, text: '' },
              { id: `opt-${ts}-d`, text: '' },
            ];
      const nextCorrect =
        nextType === 'mcq' ? d.correctAnswers.slice(0, 1) : d.correctAnswers;
      return {
        ...d,
        type: nextType,
        options: nextOptions,
        correctAnswers: nextCorrect.filter((id) => nextOptions.some((o) => o.id === id)),
      };
    });
  };

  const toggleCorrect = (optId: string) => {
    setDraft((d) => {
      if (d.type === 'mcq' || d.type === 'true_false') {
        return { ...d, correctAnswers: [optId] };
      }
      const exists = d.correctAnswers.includes(optId);
      return {
        ...d,
        correctAnswers: exists
          ? d.correctAnswers.filter((id) => id !== optId)
          : [...d.correctAnswers, optId],
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationMsg = validateBankQuestionDraft(draft);
    if (validationMsg) {
      setError(validationMsg);
      return;
    }
    setError(null);
    await onSave(draft);
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={initialItem ? 'Edit bank question' : 'Add to Question Bank'}
      description="Reusable questions can be imported into any test with one click."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="max-h-[64vh] space-y-4 overflow-y-auto pr-1">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[16px] bg-[var(--semantic-coral-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--semantic-coral-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Type Selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[var(--text-primary)]">
              Question type
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUESTION_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => handleTypeChange(t.value)}
                  className={cn(
                    'cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-all',
                    draft.type === t.value
                      ? 'clay-btn-primary text-white'
                      : 'clay-surface-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ClayInput
              label="Subject / Course"
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
              placeholder="e.g. CS301 · Data Structures"
            />
            <ClayInput
              label="Topic tag"
              value={draft.topic}
              onChange={(e) => setDraft((d) => ({ ...d, topic: e.target.value }))}
              placeholder="e.g. Graph Algorithms"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="bank-q-prompt"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Question text
            </label>
            <textarea
              id="bank-q-prompt"
              rows={3}
              value={draft.prompt}
              onChange={(e) => setDraft((d) => ({ ...d, prompt: e.target.value }))}
              placeholder="Write a clear, self-contained question..."
              className="clay-inset w-full rounded-[18px] px-4 py-3 text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
            />
          </div>

          {isObjective && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {draft.type === 'multi_select'
                    ? 'Options (check all correct)'
                    : 'Options (select one correct)'}
                </span>
                {draft.correctAnswers.length === 0 && (
                  <ClayBadge tone="coral">Select correct</ClayBadge>
                )}
              </div>

              <div className="space-y-2">
                {draft.options.map((opt, idx) => {
                  const isCorrect = draft.correctAnswers.includes(opt.id);
                  const letter = String.fromCharCode(65 + idx);
                  return (
                    <div key={opt.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleCorrect(opt.id)}
                        aria-label={`Mark option ${letter} correct`}
                        aria-pressed={isCorrect}
                        className={cn(
                          'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[12px] text-xs font-bold transition-all',
                          isCorrect
                            ? 'bg-[var(--semantic-mint)] text-white shadow-[var(--shadow-clay-sm)]'
                            : 'clay-surface-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {isCorrect ? <Check className="h-4 w-4" /> : letter}
                      </button>

                      {draft.type === 'true_false' ? (
                        <div className="clay-inset flex-1 rounded-[16px] px-3.5 py-2 text-sm font-semibold text-[var(--text-primary)]">
                          {opt.text}
                        </div>
                      ) : (
                        <div className="flex-1">
                          <ClayInput
                            value={opt.text}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                options: d.options.map((o) =>
                                  o.id === opt.id ? { ...o, text: e.target.value } : o
                                ),
                              }))
                            }
                            placeholder={`Option ${letter}`}
                          />
                        </div>
                      )}

                      {draft.type !== 'true_false' && draft.options.length > 2 && (
                        <ClayButton
                          variant="icon"
                          size="sm"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              options: d.options.filter((o) => o.id !== opt.id),
                              correctAnswers: d.correctAnswers.filter((id) => id !== opt.id),
                            }))
                          }
                          aria-label={`Remove option ${letter}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </ClayButton>
                      )}
                    </div>
                  );
                })}
              </div>

              {draft.type !== 'true_false' && draft.options.length < 6 && (
                <ClayButton
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      options: [
                        ...d.options,
                        { id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, text: '' },
                      ],
                    }))
                  }
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add option
                </ClayButton>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <ClayInput
              label="Marks"
              type="number"
              min={1}
              max={100}
              step="0.5"
              value={String(draft.marks)}
              onChange={(e) => setDraft((d) => ({ ...d, marks: Math.max(0, Number(e.target.value)) }))}
            />
            <ClayInput
              label="Negative marks"
              type="number"
              min={0}
              max={50}
              step="0.25"
              disabled={!isObjective}
              value={String(isObjective ? draft.negativeMarks : 0)}
              onChange={(e) =>
                setDraft((d) => ({ ...d, negativeMarks: Math.max(0, Number(e.target.value)) }))
              }
            />
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Difficulty
              </span>
              <div className="clay-inset flex h-[44px] items-center gap-1 rounded-[16px] p-1">
                {DIFFICULTIES.map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, difficulty: diff }))}
                    className={cn(
                      'flex-1 cursor-pointer rounded-[12px] py-1.5 text-xs font-semibold capitalize transition-all',
                      draft.difficulty === diff
                        ? 'clay-surface-sm text-[var(--accent-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {diff}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="bank-q-exp"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Explanation
              </label>
              <textarea
                id="bank-q-exp"
                rows={2}
                value={draft.explanation}
                onChange={(e) => setDraft((d) => ({ ...d, explanation: e.target.value }))}
                placeholder="Optional rationale shown in result review..."
                className="clay-inset w-full rounded-[16px] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
              />
            </div>

            {draft.type === 'long_answer' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="bank-q-rubric"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  Grading rubric
                </label>
                <textarea
                  id="bank-q-rubric"
                  rows={2}
                  value={draft.rubric}
                  onChange={(e) => setDraft((d) => ({ ...d, rubric: e.target.value }))}
                  placeholder="Key points & mark split..."
                  className="clay-inset w-full rounded-[16px] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2.5 border-t border-[var(--border-subtle)]/70 pt-3">
          <ClayButton variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </ClayButton>
          <ClayButton type="submit" variant="navy" size="sm" loading={saving}>
            {initialItem ? 'Save changes' : 'Add question'}
          </ClayButton>
        </div>
      </form>
    </Modal>
  );
}
