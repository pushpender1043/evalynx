import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  Edit3,
  Layers,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import type { DifficultyLevel, QuestionBankItem } from '../../types';
import {
  computeBankStats,
  extractBankSubjects,
  filterQuestionBankItems,
} from '../../lib/questionBank';
import { mapFirebaseError } from '../../lib/firebaseErrors';
import { cn, formatShortDate } from '../../lib/utils';
import { questionBankService } from '../../services/questionBankService';
import { isDemoReadOnlyError, triggerDemoWriteGuard } from '../demo';
import { useAuthStore } from '../../store/authStore';
import { useUIStore } from '../../store/uiStore';
import { QuestionBankIllustration } from '../../components/illustrations';
import {
  ClayBadge,
  ClayButton,
  ClayCard,
  EmptyState,
  Loader,
  Modal,
  StatChip,
} from '../../components/ui';
import { BankQuestionFormModal, type BankQuestionDraft } from './BankQuestionFormModal';

const TYPE_LABELS: Record<QuestionBankItem['type'], string> = {
  mcq: 'MCQ',
  multi_select: 'Multiple-Correct',
  true_false: 'True / False',
  short_answer: 'Short Answer',
  long_answer: 'Long Answer',
};

export function QuestionBankView() {
  const user = useAuthStore((s) => s.user);
  const isDemo = useAuthStore((s) => s.isDemo);
  const globalSearch = useUIStore((s) => s.searchQuery);
  const pushToast = useUIStore((s) => s.pushToast);

  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [localSearch, setLocalSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionBankItem['type']>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | DifficultyLevel>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<QuestionBankItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<QuestionBankItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadBank = async (uid: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await questionBankService.listProfessorBank(uid);
      setItems(res);
    } catch (err) {
      setError(mapFirebaseError(err, 'Unable to load your Question Bank.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user?.uid) return;
    void loadBank(user.uid);
  }, [user?.uid, isDemo]);

  const stats = useMemo(() => computeBankStats(items), [items]);
  const subjects = useMemo(() => extractBankSubjects(items), [items]);
  const filtered = useMemo(
    () =>
      filterQuestionBankItems(items, {
        search: localSearch || globalSearch,
        subject: subjectFilter,
        type: typeFilter,
        difficulty: difficultyFilter,
      }),
    [items, localSearch, globalSearch, subjectFilter, typeFilter, difficultyFilter]
  );

  const handleOpenCreate = () => {
    if (triggerDemoWriteGuard('add questions to your Question Bank')) return;
    setEditingItem(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item: QuestionBankItem) => {
    if (triggerDemoWriteGuard('edit a Question Bank item')) return;
    setEditingItem(item);
    setFormOpen(true);
  };

  const handleSaveForm = async (draft: BankQuestionDraft) => {
    if (!user) return;
    setSaving(true);
    try {
      if (editingItem) {
        await questionBankService.updateBankQuestion(editingItem.id, draft);
        pushToast({
          title: 'Question updated',
          description: 'Changes saved to your Question Bank.',
          tone: 'success',
        });
      } else {
        await questionBankService.createBankQuestion({
          ownerId: user.uid,
          ...draft,
        });
        pushToast({
          title: 'Question added',
          description: 'Saved to your reusable Question Bank.',
          tone: 'success',
        });
      }
      setFormOpen(false);
      setEditingItem(null);
      await loadBank(user.uid);
    } catch (err) {
      if (isDemoReadOnlyError(err)) return;
      pushToast({
        title: 'Save failed',
        description: mapFirebaseError(err),
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (item: QuestionBankItem) => {
    if (triggerDemoWriteGuard('duplicate a Question Bank item')) return;
    if (!user) return;
    try {
      await questionBankService.createBankQuestion({
        ownerId: user.uid,
        subject: item.subject,
        topic: item.topic,
        type: item.type,
        difficulty: item.difficulty,
        prompt: `${item.prompt} (Copy)`,
        options: item.options.map((o) => ({ ...o })),
        correctAnswers: [...item.correctAnswers],
        marks: item.marks,
        negativeMarks: item.negativeMarks,
        explanation: item.explanation,
        rubric: item.rubric,
      });
      pushToast({
        title: 'Question duplicated',
        description: 'Added a copy to your Question Bank.',
        tone: 'success',
      });
      await loadBank(user.uid);
    } catch (err) {
      if (isDemoReadOnlyError(err)) return;
      pushToast({
        title: 'Could not duplicate question',
        description: mapFirebaseError(err),
        tone: 'danger',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user) return;
    setDeleting(true);
    try {
      await questionBankService.deleteBankQuestion(deleteTarget.id);
      setItems((prev) => prev.filter((i) => i.id !== deleteTarget.id));
      pushToast({
        title: 'Question removed',
        description: 'Deleted from your Question Bank.',
        tone: 'success',
      });
      setDeleteTarget(null);
    } catch (err) {
      if (isDemoReadOnlyError(err)) return;
      pushToast({
        title: 'Delete failed',
        description: mapFirebaseError(err),
        tone: 'danger',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Question Bank
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Organize reusable questions by subject, topic, and difficulty for any assessment.
          </p>
        </div>

        <ClayButton
          variant="navy"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={handleOpenCreate}
          className="self-start sm:self-auto"
        >
          Add question
        </ClayButton>
      </div>

      {/* Stats strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatChip
          label="Total Questions"
          value={stats.total}
          icon={<BookOpen className="h-4 w-4" strokeWidth={1.8} />}
        />
        <StatChip
          label="Subjects"
          value={stats.subjects}
          icon={<Layers className="h-4 w-4" strokeWidth={1.8} />}
        />
        <StatChip
          label="Topics"
          value={stats.topics}
          icon={<Tag className="h-4 w-4" strokeWidth={1.8} />}
        />
        <StatChip
          label="Auto / Manual"
          value={`${stats.objectiveCount} / ${stats.subjectiveCount}`}
          icon={<Check className="h-4 w-4" strokeWidth={1.8} />}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[18px] bg-[var(--semantic-coral-soft)] px-4 py-3 text-xs font-medium text-[var(--semantic-coral-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Search & Filters */}
      <ClayCard className="space-y-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="clay-inset relative flex items-center md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search prompt, subject, or topic..."
              aria-label="Search Question Bank"
              className="h-10 w-full rounded-[16px] bg-transparent pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            aria-label="Filter by subject"
            className="clay-inset h-10 rounded-[16px] px-3.5 text-xs font-semibold text-[var(--text-primary)] focus:outline-none md:col-span-3"
          >
            <option value="all">All subjects</option>
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | QuestionBankItem['type'])}
            aria-label="Filter by question type"
            className="clay-inset h-10 rounded-[16px] px-3.5 text-xs font-semibold text-[var(--text-primary)] focus:outline-none md:col-span-2"
          >
            <option value="all">All types</option>
            <option value="mcq">MCQ (Single)</option>
            <option value="multi_select">Multiple-Correct</option>
            <option value="true_false">True / False</option>
            <option value="short_answer">Short Answer</option>
            <option value="long_answer">Long Answer</option>
          </select>

          <select
            value={difficultyFilter}
            onChange={(e) => setDifficultyFilter(e.target.value as 'all' | DifficultyLevel)}
            aria-label="Filter by difficulty"
            className="clay-inset h-10 rounded-[16px] px-3.5 text-xs font-semibold text-[var(--text-primary)] focus:outline-none md:col-span-2"
          >
            <option value="all">All levels</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
        </div>
      </ClayCard>

      {/* Bank Items */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader size="md" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          illustration={<QuestionBankIllustration size={136} />}
          title={
            items.length === 0 ? 'Your Question Bank is empty' : 'No questions match your filters'
          }
          description={
            items.length === 0
              ? 'Add reusable questions here or click "Save to Bank" on any question inside the Test Builder.'
              : 'Try clearing search or changing subject, type, or difficulty filters.'
          }
          actionLabel={items.length === 0 ? 'Add first question' : undefined}
          onAction={items.length === 0 ? handleOpenCreate : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((item) => (
            <ClayCard key={item.id} className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ClayBadge tone="purple">{TYPE_LABELS[item.type]}</ClayBadge>
                    <ClayBadge
                      tone={item.difficulty === 'hard' ? 'coral' : item.difficulty === 'easy' ? 'mint' : 'neutral'}
                      className="capitalize"
                    >
                      {item.difficulty}
                    </ClayBadge>
                    <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                      {item.marks} {item.marks === 1 ? 'mark' : 'marks'}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {formatShortDate(item.createdAt)}
                  </span>
                </div>

                <div>
                  <h2 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                    {item.prompt}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {item.subject} · <span className="font-semibold">{item.topic}</span>
                  </p>
                </div>

                {item.options.length > 0 && (
                  <ul className="space-y-1.5">
                    {item.options.map((opt, idx) => {
                      const isCorrect = item.correctAnswers.includes(opt.id);
                      const letter = String.fromCharCode(65 + idx);
                      return (
                        <li
                          key={opt.id}
                          className={cn(
                            'flex items-center gap-2 rounded-[12px] px-3 py-1.5 text-xs',
                            isCorrect
                              ? 'bg-[var(--semantic-mint-soft)] font-semibold text-[var(--semantic-mint-text)]'
                              : 'bg-[var(--bg-surface-tinted)] text-[var(--text-secondary)]'
                          )}
                        >
                          <span className="font-bold">{letter}.</span>
                          <span className="flex-1">{opt.text}</span>
                          {isCorrect && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {item.rubric && (
                  <p className="rounded-[12px] bg-[var(--bg-surface-tinted)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                    <strong className="text-[var(--text-primary)]">Rubric:</strong> {item.rubric}
                  </p>
                )}

                {item.explanation && (
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    <strong className="text-[var(--text-secondary)]">Explanation:</strong>{' '}
                    {item.explanation}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)]/60 pt-3">
                <ClayButton
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenEdit(item)}
                  leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                >
                  Edit
                </ClayButton>
                <ClayButton
                  variant="icon"
                  size="sm"
                  onClick={() => void handleDuplicate(item)}
                  aria-label="Duplicate question"
                  title="Duplicate in bank"
                >
                  <Copy className="h-3.5 w-3.5" />
                </ClayButton>
                <ClayButton
                  variant="icon"
                  size="sm"
                  onClick={() => {
                    if (triggerDemoWriteGuard('delete a Question Bank item')) return;
                    setDeleteTarget(item);
                  }}
                  aria-label="Delete question"
                  title="Delete from bank"
                  className="text-[var(--semantic-coral-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </ClayButton>
              </div>
            </ClayCard>
          ))}
        </div>
      )}

      <BankQuestionFormModal
        open={formOpen}
        onClose={() => {
          if (!saving) {
            setFormOpen(false);
            setEditingItem(null);
          }
        }}
        initialItem={editingItem}
        saving={saving}
        onSave={handleSaveForm}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Delete question from bank?"
        description="Tests that already imported this question keep their own copy."
      >
        <div className="flex justify-end gap-2.5 pt-2">
          <ClayButton variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>
            Cancel
          </ClayButton>
          <ClayButton
            variant="danger"
            size="sm"
            loading={deleting}
            onClick={() => void handleConfirmDelete()}
          >
            Delete question
          </ClayButton>
        </div>
      </Modal>
    </div>
  );
}
