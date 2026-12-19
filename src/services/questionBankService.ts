import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DemoReadOnlyError,
  isDemoModeActive,
  triggerDemoWriteGuard,
} from '../features/demo/demoStore';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type { BuilderQuestion, QuestionBankItem } from '../types';
import { requireFirebaseDb } from './firebase';
import { toIsoString } from './testService';

export const questionBankService = {
  async saveQuestionToBank(params: {
    ownerId: string;
    subject: string;
    question: BuilderQuestion;
  }): Promise<string> {
    if (triggerDemoWriteGuard('save questions to your Question Bank')) {
      throw new DemoReadOnlyError('save questions to your Question Bank');
    }
    const db = requireFirebaseDb();
    const path = 'questionBank';
    try {
      const ref = await addDoc(collection(db, path), {
        ownerId: params.ownerId,
        subject: params.subject.trim() || 'General',
        topic: params.question.topic.trim() || 'General',
        type: params.question.type,
        difficulty: params.question.difficulty,
        prompt: params.question.prompt.trim(),
        imageUrl: params.question.imageUrl || null,
        options: params.question.options,
        correctAnswers: params.question.correctAnswers,
        marks: params.question.marks,
        negativeMarks: params.question.negativeMarks,
        explanation: params.question.explanation.trim(),
        rubric: params.question.rubric?.trim() || null,
        aiGenerated: false,
        tags: [params.question.topic.trim() || 'General', params.question.difficulty],
        createdAt: serverTimestamp(),
      });
      return ref.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async createBankQuestion(params: {
    ownerId: string;
    subject: string;
    topic: string;
    type: QuestionBankItem['type'];
    difficulty: QuestionBankItem['difficulty'];
    prompt: string;
    options: QuestionBankItem['options'];
    correctAnswers: string[];
    marks: number;
    negativeMarks: number;
    explanation: string;
    rubric?: string;
  }): Promise<QuestionBankItem> {
    if (triggerDemoWriteGuard('add questions to your Question Bank')) {
      throw new DemoReadOnlyError('add questions to your Question Bank');
    }
    const db = requireFirebaseDb();
    const path = 'questionBank';
    const topic = params.topic.trim() || 'General';
    const subject = params.subject.trim() || 'General';
    const payload = {
      ownerId: params.ownerId,
      subject,
      topic,
      type: params.type,
      difficulty: params.difficulty,
      prompt: params.prompt.trim(),
      imageUrl: null,
      options: params.options,
      correctAnswers: params.correctAnswers,
      marks: Math.max(0, Number(params.marks) || 1),
      negativeMarks: Math.max(0, Number(params.negativeMarks) || 0),
      explanation: params.explanation.trim(),
      rubric: params.rubric?.trim() || null,
      aiGenerated: false,
      tags: [topic, params.difficulty],
      createdAt: serverTimestamp(),
    };
    try {
      const ref = await addDoc(collection(db, path), payload);
      return {
        id: ref.id,
        ownerId: params.ownerId,
        subject,
        topic,
        type: params.type,
        difficulty: params.difficulty,
        prompt: payload.prompt,
        options: payload.options,
        correctAnswers: payload.correctAnswers,
        marks: payload.marks,
        negativeMarks: payload.negativeMarks,
        explanation: payload.explanation,
        rubric: payload.rubric ?? undefined,
        aiGenerated: false,
        tags: payload.tags,
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  },

  async updateBankQuestion(
    itemId: string,
    patch: {
      subject: string;
      topic: string;
      type: QuestionBankItem['type'];
      difficulty: QuestionBankItem['difficulty'];
      prompt: string;
      options: QuestionBankItem['options'];
      correctAnswers: string[];
      marks: number;
      negativeMarks: number;
      explanation: string;
      rubric?: string;
    }
  ): Promise<void> {
    if (triggerDemoWriteGuard('edit a Question Bank item')) {
      throw new DemoReadOnlyError('edit a Question Bank item');
    }
    const db = requireFirebaseDb();
    const path = `questionBank/${itemId}`;
    const topic = patch.topic.trim() || 'General';
    try {
      await updateDoc(doc(db, 'questionBank', itemId), {
        subject: patch.subject.trim() || 'General',
        topic,
        type: patch.type,
        difficulty: patch.difficulty,
        prompt: patch.prompt.trim(),
        options: patch.options,
        correctAnswers: patch.correctAnswers,
        marks: Math.max(0, Number(patch.marks) || 1),
        negativeMarks: Math.max(0, Number(patch.negativeMarks) || 0),
        explanation: patch.explanation.trim(),
        rubric: patch.rubric?.trim() || null,
        tags: [topic, patch.difficulty],
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },

  async deleteBankQuestion(itemId: string): Promise<void> {
    if (triggerDemoWriteGuard('delete a Question Bank item')) {
      throw new DemoReadOnlyError('delete a Question Bank item');
    }
    const db = requireFirebaseDb();
    const path = `questionBank/${itemId}`;
    try {
      await deleteDoc(doc(db, 'questionBank', itemId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  async listProfessorBank(ownerId: string): Promise<QuestionBankItem[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.listProfessorBank();
    }
    const db = requireFirebaseDb();
    const path = 'questionBank';
    try {
      const snap = await getDocs(query(collection(db, path), where('ownerId', '==', ownerId)));
      return snap.docs
        .map((d): QuestionBankItem => {
          const raw = d.data() as Record<string, unknown>;
          const difficulty: QuestionBankItem['difficulty'] =
            raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium';
          return {
            id: d.id,
            ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : ownerId,
            subject: typeof raw.subject === 'string' ? raw.subject : 'General',
            topic: typeof raw.topic === 'string' ? raw.topic : 'General',
            type: (typeof raw.type === 'string' ? raw.type : 'mcq') as QuestionBankItem['type'],
            difficulty,
            prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
            imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : undefined,
            options: Array.isArray(raw.options) ? (raw.options as QuestionBankItem['options']) : [],
            correctAnswers: Array.isArray(raw.correctAnswers)
              ? (raw.correctAnswers as string[])
              : [],
            marks: typeof raw.marks === 'number' ? raw.marks : 1,
            negativeMarks: typeof raw.negativeMarks === 'number' ? raw.negativeMarks : 0,
            explanation: typeof raw.explanation === 'string' ? raw.explanation : '',
            rubric: typeof raw.rubric === 'string' ? raw.rubric : undefined,
            aiGenerated: Boolean(raw.aiGenerated),
            tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [],
            createdAt: toIsoString(raw.createdAt),
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  },
};
