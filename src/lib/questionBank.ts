import type {
  BuilderQuestion,
  DifficultyLevel,
  QuestionBankItem,
} from '../types';

export interface QuestionBankFilter {
  search?: string;
  subject?: string;
  difficulty?: 'all' | DifficultyLevel;
  type?: 'all' | QuestionBankItem['type'];
}

/**
 * Filter question bank items by search query, subject, difficulty, and question type.
 */
export function filterQuestionBankItems(
  items: readonly QuestionBankItem[],
  filter: QuestionBankFilter
): QuestionBankItem[] {
  const q = (filter.search ?? '').trim().toLowerCase();
  const subjectFilter = (filter.subject ?? 'all').trim();
  const diffFilter = filter.difficulty ?? 'all';
  const typeFilter = filter.type ?? 'all';

  return items
    .filter((item) => {
      if (subjectFilter !== 'all' && item.subject !== subjectFilter) return false;
      if (diffFilter !== 'all' && item.difficulty !== diffFilter) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Extract sorted unique subjects from bank items.
 */
export function extractBankSubjects(items: readonly QuestionBankItem[]): string[] {
  return Array.from(new Set(items.map((item) => item.subject.trim()).filter(Boolean))).sort(
    (a, b) => a.localeCompare(b)
  );
}

/**
 * Compute quick summary counts for the Question Bank header strip.
 */
export function computeBankStats(items: readonly QuestionBankItem[]): {
  total: number;
  subjects: number;
  topics: number;
  objectiveCount: number;
  subjectiveCount: number;
} {
  const subjects = new Set<string>();
  const topics = new Set<string>();
  let objectiveCount = 0;
  let subjectiveCount = 0;

  for (const item of items) {
    if (item.subject.trim()) subjects.add(item.subject.trim());
    if (item.topic.trim()) topics.add(item.topic.trim());
    if (item.type === 'mcq' || item.type === 'multi_select' || item.type === 'true_false') {
      objectiveCount += 1;
    } else {
      subjectiveCount += 1;
    }
  }

  return {
    total: items.length,
    subjects: subjects.size,
    topics: topics.size,
    objectiveCount,
    subjectiveCount,
  };
}

/**
 * Clone a QuestionBankItem into an independent BuilderQuestion with fresh question and option IDs
 * so importing the same item multiple times or editing it never mutates the bank entry.
 */
export function bankItemToBuilderQuestion(
  item: QuestionBankItem,
  order: number,
  seed = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
): BuilderQuestion {
  const optionIdMap = new Map<string, string>();
  const isTrueFalse = item.type === 'true_false';

  const options = isTrueFalse
    ? [
        { id: 'opt-true', text: 'True' },
        { id: 'opt-false', text: 'False' },
      ]
    : item.options.map((opt, idx) => {
        const freshId = `opt-${seed}-${idx}`;
        optionIdMap.set(opt.id, freshId);
        return { id: freshId, text: opt.text };
      });

  const correctAnswers = isTrueFalse
    ? item.correctAnswers.map((id) =>
        id.toLowerCase().includes('false') ? 'opt-false' : 'opt-true'
      )
    : item.correctAnswers.map((id) => optionIdMap.get(id) ?? id).filter(Boolean);

  return {
    id: `q-${seed}`,
    order,
    type: item.type,
    prompt: item.prompt,
    imageUrl: item.imageUrl,
    options,
    correctAnswers,
    marks: Math.max(0, Number(item.marks) || 1),
    negativeMarks: Math.max(0, Number(item.negativeMarks) || 0),
    difficulty: item.difficulty,
    topic: item.topic || 'General',
    explanation: item.explanation || '',
    rubric: item.rubric || '',
    savedToBank: true,
  };
}

/**
 * Validate a Question Bank item draft before saving to Firestore.
 */
export function validateBankQuestionDraft(draft: {
  prompt: string;
  subject: string;
  type: QuestionBankItem['type'];
  options: Array<{ id: string; text: string }>;
  correctAnswers: string[];
  marks: number;
}): string | null {
  if (!draft.prompt.trim()) return 'Question text is required.';
  if (!draft.subject.trim()) return 'Subject is required.';
  if (!Number.isFinite(draft.marks) || draft.marks <= 0) return 'Marks must be greater than 0.';

  if (draft.type === 'mcq' || draft.type === 'multi_select') {
    const filled = draft.options.filter((o) => o.text.trim().length > 0);
    if (filled.length < 2) return 'Provide at least 2 answer options.';
    const validIds = new Set(filled.map((o) => o.id));
    const validCorrect = draft.correctAnswers.filter((id) => validIds.has(id));
    if (validCorrect.length === 0) return 'Select at least one correct answer.';
    if (draft.type === 'mcq' && validCorrect.length > 1) {
      return 'Single-choice MCQ can only have one correct answer.';
    }
  } else if (draft.type === 'true_false') {
    const validIds = new Set(draft.options.map((o) => o.id));
    const validCorrect = draft.correctAnswers.filter((id) => validIds.has(id));
    if (validCorrect.length !== 1) return 'Select True or False as the correct answer.';
  }

  return null;
}
