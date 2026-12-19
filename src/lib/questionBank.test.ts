import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionBankItem } from '../types';
import {
  bankItemToBuilderQuestion,
  computeBankStats,
  extractBankSubjects,
  filterQuestionBankItems,
  validateBankQuestionDraft,
} from './questionBank';

const SAMPLE_ITEMS: QuestionBankItem[] = [
  {
    id: 'b1',
    ownerId: 'prof-1',
    subject: 'CS301 · DSA',
    topic: 'Graphs',
    type: 'mcq',
    difficulty: 'medium',
    prompt: 'What is Dijkstra complexity with binary heap?',
    options: [
      { id: 'o1', text: 'O(V^2)' },
      { id: 'o2', text: 'O((V+E) log V)' },
    ],
    correctAnswers: ['o2'],
    marks: 4,
    negativeMarks: 1,
    explanation: 'Min-heap extract-min + decrease-key.',
    aiGenerated: false,
    tags: ['Graphs', 'medium'],
    createdAt: '2026-11-10T10:00:00.000Z',
  },
  {
    id: 'b2',
    ownerId: 'prof-1',
    subject: 'CS304 · DBMS',
    topic: 'Normalization',
    type: 'true_false',
    difficulty: 'easy',
    prompt: 'Every BCNF relation is in 3NF.',
    options: [
      { id: 'opt-true', text: 'True' },
      { id: 'opt-false', text: 'False' },
    ],
    correctAnswers: ['opt-true'],
    marks: 2,
    negativeMarks: 0,
    explanation: 'BCNF is strictly stronger than 3NF.',
    aiGenerated: false,
    tags: ['Normalization', 'easy'],
    createdAt: '2026-11-15T10:00:00.000Z',
  },
  {
    id: 'b3',
    ownerId: 'prof-1',
    subject: 'CS301 · DSA',
    topic: 'Amortized Analysis',
    type: 'long_answer',
    difficulty: 'hard',
    prompt: 'Prove dynamic array doubling is O(1) amortized.',
    options: [],
    correctAnswers: [],
    marks: 8,
    negativeMarks: 0,
    explanation: 'Aggregate geometric series.',
    rubric: '4 pts series, 4 pts proof.',
    aiGenerated: false,
    tags: ['Amortized Analysis', 'hard'],
    createdAt: '2026-11-12T10:00:00.000Z',
  },
];

test('filterQuestionBankItems filters and sorts newest first', () => {
  const all = filterQuestionBankItems(SAMPLE_ITEMS, {});
  assert.deepEqual(all.map((i) => i.id), ['b2', 'b3', 'b1']);

  const bySubject = filterQuestionBankItems(SAMPLE_ITEMS, { subject: 'CS301 · DSA' });
  assert.deepEqual(bySubject.map((i) => i.id), ['b3', 'b1']);

  const bySearch = filterQuestionBankItems(SAMPLE_ITEMS, { search: 'dijkstra' });
  assert.deepEqual(bySearch.map((i) => i.id), ['b1']);

  const byDiff = filterQuestionBankItems(SAMPLE_ITEMS, { difficulty: 'hard' });
  assert.deepEqual(byDiff.map((i) => i.id), ['b3']);

  const byType = filterQuestionBankItems(SAMPLE_ITEMS, { type: 'true_false' });
  assert.deepEqual(byType.map((i) => i.id), ['b2']);
});

test('extractBankSubjects and computeBankStats summarize bank cleanly', () => {
  assert.deepEqual(extractBankSubjects(SAMPLE_ITEMS), ['CS301 · DSA', 'CS304 · DBMS']);
  const stats = computeBankStats(SAMPLE_ITEMS);
  assert.deepEqual(stats, {
    total: 3,
    subjects: 2,
    topics: 3,
    objectiveCount: 2,
    subjectiveCount: 1,
  });
});

test('bankItemToBuilderQuestion clones option IDs and preserves correctAnswers mapping', () => {
  const cloned = bankItemToBuilderQuestion(SAMPLE_ITEMS[0], 2, 'seed1');
  assert.equal(cloned.id, 'q-seed1');
  assert.equal(cloned.order, 2);
  assert.equal(cloned.options.length, 2);
  assert.notEqual(cloned.options[1].id, 'o2');
  assert.deepEqual(cloned.correctAnswers, [cloned.options[1].id]);
  assert.equal(cloned.savedToBank, true);

  const tfCloned = bankItemToBuilderQuestion(SAMPLE_ITEMS[1], 0, 'seed2');
  assert.deepEqual(tfCloned.correctAnswers, ['opt-true']);
});

test('validateBankQuestionDraft enforces required fields and objective answers', () => {
  assert.equal(
    validateBankQuestionDraft({
      prompt: '',
      subject: 'DSA',
      type: 'mcq',
      options: [],
      correctAnswers: [],
      marks: 2,
    }),
    'Question text is required.'
  );
  assert.equal(
    validateBankQuestionDraft({
      prompt: 'Pick one',
      subject: 'DSA',
      type: 'mcq',
      options: [
        { id: 'a', text: 'One' },
        { id: 'b', text: 'Two' },
      ],
      correctAnswers: [],
      marks: 2,
    }),
    'Select at least one correct answer.'
  );
  assert.equal(
    validateBankQuestionDraft({
      prompt: 'Pick one',
      subject: 'DSA',
      type: 'mcq',
      options: [
        { id: 'a', text: 'One' },
        { id: 'b', text: 'Two' },
      ],
      correctAnswers: ['a'],
      marks: 2,
    }),
    null
  );
});
