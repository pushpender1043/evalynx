import { useEffect, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import type { BuilderQuestion, DifficultyLevel, QuestionBankItem } from '../../types';
import {
  bankItemToBuilderQuestion,
  extractBankSubjects,
  filterQuestionBankItems,
} from '../../lib/questionBank';
import { mapFirebaseError } from '../../lib/firebaseErrors';
import { cn } from '../../lib/utils';
import { questionBankService } from '../../services/questionBankService';
import { QuestionBankIllustration } from '../../components/illustrations';
import { ClayBadge, ClayButton, EmptyState, Loader, Modal } from '../../components/ui';

interface ImportFromBankModalProps {
  open: boolean;
  onClose: () => void;
  ownerId: string;
  startingOrder: number;
  onImport: (questions: BuilderQuestion[]) => void;
}

const TYPE_LABELS: Record<QuestionBankItem['type'], string> = {
  mcq: 'MCQ',
  multi_select: 'Multi-Correct',
  true_false: 'True/False',
  short_answer: 'Short Answer',
  long_answer: 'Long Answer',
};

export function ImportFromBankModal({
  open,
  onClose,
  ownerId,
  startingOrder,
  onImport,
}: ImportFromBankModalProps) {
  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('all');
  const [difficulty, setDifficulty] = useState<'all' | DifficultyLevel>('all');
  const [type, setType] = useState<'all' | QuestionBankItem['type']>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !ownerId) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedIds(new Set());

    void questionBankService
      .listProfessorBank(ownerId)
      .then((res) => {
        if (!active) return;
        setItems(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(mapFirebaseError(err, 'Unable to load your Question Bank.'));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, ownerId]);

  const subjects = useMemo(() => extractBankSubjects(items), [items]);
  const filtered = useMemo(
    () => filterQuestionBankItems(items, { search, subject, difficulty, type }),
    [items, search, subject, difficulty, type]
  );

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds]
  );
  const selectedMarks = useMemo(
    () => selectedItems.reduce((sum, i) => sum + (Number(i.marks) || 0), 0),
    [selectedItems]
  );

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllFiltered = () => {
    const allSelected = filtered.length > 0 && filtered.every((i) => selectedIds.has(i.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filtered.forEach((i) => next.delete(i.id));
      } else {
        filtered.forEach((i) => next.add(i.id));
      }
      return next;
    });
  };

  const handleImportClick = () => {
    const now = Date.now();
    const cloned = selectedItems.map((item, idx) =>
      bankItemToBuilderQuestion(
        item,
        startingOrder + idx,
        `${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`
      )
    );
    onImport(cloned);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import from Question Bank"
      description="Select reusable questions to clone into this test with fresh IDs."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Filter controls */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <div className="clay-inset relative flex items-center sm:col-span-5">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search prompt or topic..."
              aria-label="Search question bank"
              className="h-9 w-full rounded-[14px] bg-transparent pl-9 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            aria-label="Filter by subject"
            className="clay-inset h-9 rounded-[14px] px-3 text-xs font-medium text-[var(--text-primary)] focus:outline-none sm:col-span-3"
          >
            <option value="all">All subjects</option>
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'all' | QuestionBankItem['type'])}
            aria-label="Filter by question type"
            className="clay-inset h-9 rounded-[14px] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none sm:col-span-2"
          >
            <option value="all">All types</option>
            <option value="mcq">MCQ</option>
            <option value="multi_select">Multi</option>
            <option value="true_false">True/False</option>
            <option value="short_answer">Short</option>
            <option value="long_answer">Long</option>
          </select>

          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as 'all' | DifficultyLevel)}
            aria-label="Filter by difficulty"
            className="clay-inset h-9 rounded-[14px] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none sm:col-span-2"
          >
            <option value="all">All levels</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>

        {/* Picker list */}
        <div className="max-h-[48vh] space-y-2.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader size="md" />
            </div>
          ) : error ? (
            <p className="rounded-[16px] bg-[var(--semantic-coral-soft)] px-4 py-3 text-xs font-medium text-[var(--semantic-coral-text)]">
              {error}
            </p>
          ) : filtered.length === 0 ? (
            <EmptyState
              embedded
              compact
              illustration={<QuestionBankIllustration size={108} />}
              title={items.length === 0 ? 'Question Bank is empty' : 'No matching questions'}
              description={
                items.length === 0
                  ? 'Save questions from any test or add them directly on the Question Bank page.'
                  : 'Try adjusting your search or filter selections.'
              }
            />
          ) : (
            <>
              <div className="flex items-center justify-between px-1 text-[11px] text-[var(--text-muted)]">
                <span>{filtered.length} matching question(s)</span>
                <button
                  type="button"
                  onClick={toggleAllFiltered}
                  className="cursor-pointer font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {filtered.every((i) => selectedIds.has(i.id))
                    ? 'Deselect filtered'
                    : 'Select all filtered'}
                </button>
              </div>

              {filtered.map((item) => {
                const checked = selectedIds.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleItem(item.id)}
                    aria-pressed={checked}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-3 rounded-[18px] p-3.5 text-left transition-all',
                      checked
                        ? 'bg-[var(--accent-soft)] ring-2 ring-[var(--accent-primary)]/45'
                        : 'bg-[var(--bg-surface-tinted)] hover:bg-[var(--bg-surface-hover)]'
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[7px] border transition-colors',
                        checked
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                      )}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="line-clamp-2 text-xs font-bold text-[var(--text-primary)]">
                        {item.prompt}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <ClayBadge tone="purple">{TYPE_LABELS[item.type]}</ClayBadge>
                        <ClayBadge tone="neutral" className="capitalize">
                          {item.difficulty}
                        </ClayBadge>
                        <span className="text-[var(--text-secondary)]">
                          {item.topic} · {item.marks} {item.marks === 1 ? 'mark' : 'marks'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)]/70 pt-3">
          <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
            {selectedItems.length} selected · +{selectedMarks} marks
          </span>
          <div className="flex gap-2">
            <ClayButton variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </ClayButton>
            <ClayButton
              variant="navy"
              size="sm"
              disabled={selectedItems.length === 0}
              onClick={handleImportClick}
            >
              Import {selectedItems.length > 0 ? selectedItems.length : ''} question
              {selectedItems.length === 1 ? '' : 's'}
            </ClayButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
