import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DemoReadOnlyError,
  isDemoModeActive,
  triggerDemoWriteGuard,
} from '../features/demo/demoStore';
import { generateSessionId, VIOLATION_BATCH_WINDOW_MS } from '../lib/examSecurity';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import { computeEffectiveTestStatus, gradeAttempt, shuffleArray } from '../lib/grading';
import { computeIntegrityMetrics, isStrikeCountableViolation, VIOLATION_LABELS } from '../lib/proctoring';
import type {
  AiGradeSuggestionMeta,
  AttemptAnswer,
  AttemptSnapshot,
  AttemptStatus,
  AttemptViolation,
  IntegrityAlert,
  PublicQuestion,
  QuestionAnswerKeyEntry,
  QuestionGradeDetail,
  RiskLevel,
  ShowResultMode,
  TestAttempt,
  TestItem,
  UserProfile,
  ViolationSeverity,
  ViolationType,
} from '../types';
import { requireFirebaseDb } from './firebase';
import { testService } from './testService';

interface PendingViolationItem {
  docId: string;
  type: ViolationType;
  label: string;
  strikeNumber: number;
  professorId: string;
  studentName: string;
  testTitle: string;
  metrics: ReturnType<typeof computeIntegrityMetrics>;
  payload: Record<string, unknown>;
}

const pendingViolationQueues = new Map<
  string,
  { items: PendingViolationItem[]; timerId: ReturnType<typeof setTimeout> | null }
>();

function toMillis(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = new Date(val).getTime();
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function mapAttemptDoc(id: string, data: Record<string, unknown>): TestAttempt {
  const status: AttemptStatus =
    data.status === 'submitted' ||
    data.status === 'auto_submitted' ||
    data.status === 'evaluated'
      ? data.status
      : 'in_progress';

  const showResultMode: ShowResultMode =
    data.showResultMode === 'after_review' ? 'after_review' : 'immediate';

  return {
    id,
    testId: typeof data.testId === 'string' ? data.testId : '',
    testTitle: typeof data.testTitle === 'string' ? data.testTitle : 'Assessment',
    testCode: typeof data.testCode === 'string' ? data.testCode : '',
    subject: typeof data.subject === 'string' ? data.subject : '',
    professorId: typeof data.professorId === 'string' ? data.professorId : '',
    studentId: typeof data.studentId === 'string' ? data.studentId : '',
    studentName: typeof data.studentName === 'string' ? data.studentName : 'Student',
    studentEmail: typeof data.studentEmail === 'string' ? data.studentEmail : '',
    attemptNumber: typeof data.attemptNumber === 'number' ? data.attemptNumber : 1,
    status,
    startedAtMs: toMillis(data.startedAt ?? data.startedAtMs),
    endsAtMs: data.endsAt ? toMillis(data.endsAt) : toMillis(data.startedAt ?? data.startedAtMs) + (typeof data.durationMinutes === 'number' ? data.durationMinutes : 60) * 60_000,
    durationMinutes: typeof data.durationMinutes === 'number' ? data.durationMinutes : 60,
    sessionId: typeof data.sessionId === 'string' && data.sessionId ? data.sessionId : undefined,
    lastSeenMs: data.lastSeen ? toMillis(data.lastSeen) : undefined,
    submittedAtMs: data.submittedAt ? toMillis(data.submittedAt) : undefined,
    timeTakenSeconds:
      typeof data.timeTakenSeconds === 'number' ? data.timeTakenSeconds : undefined,
    questionOrder: Array.isArray(data.questionOrder) ? (data.questionOrder as string[]) : [],
    optionOrders:
      data.optionOrders && typeof data.optionOrders === 'object'
        ? (data.optionOrders as Record<string, string[]>)
        : {},
    answers:
      data.answers && typeof data.answers === 'object'
        ? (data.answers as Record<string, AttemptAnswer>)
        : {},
    flaggedQuestionIds: Array.isArray(data.flaggedQuestionIds)
      ? (data.flaggedQuestionIds as string[])
      : [],
    score: typeof data.score === 'number' ? data.score : 0,
    totalMarks: typeof data.totalMarks === 'number' ? data.totalMarks : 0,
    percentage: typeof data.percentage === 'number' ? data.percentage : 0,
    passed: Boolean(data.passed),
    correctCount: typeof data.correctCount === 'number' ? data.correctCount : 0,
    wrongCount: typeof data.wrongCount === 'number' ? data.wrongCount : 0,
    skippedCount: typeof data.skippedCount === 'number' ? data.skippedCount : 0,
    pendingReviewCount: typeof data.pendingReviewCount === 'number' ? data.pendingReviewCount : 0,
    questionGrades:
      data.questionGrades && typeof data.questionGrades === 'object'
        ? (data.questionGrades as Record<string, QuestionGradeDetail>)
        : {},
    showResultMode,
    resultPublishedToStudent: Boolean(data.resultPublishedToStudent),
    proctoringEnabled: Boolean(data.proctoringEnabled ?? false),
    violationCount: typeof data.violationCount === 'number' ? data.violationCount : 0,
    tabSwitchCount: typeof data.tabSwitchCount === 'number' ? data.tabSwitchCount : 0,
    integrityScore: typeof data.integrityScore === 'number' ? data.integrityScore : 100,
    riskLevel:
      data.riskLevel === 'high' || data.riskLevel === 'medium' || data.riskLevel === 'low'
        ? (data.riskLevel as RiskLevel)
        : 'low',
    primaryViolationReason:
      typeof data.primaryViolationReason === 'string' ? data.primaryViolationReason : '',
    autoSubmitReason:
      typeof data.autoSubmitReason === 'string' && data.autoSubmitReason
        ? data.autoSubmitReason
        : undefined,
    professorFlagged: Boolean(data.professorFlagged ?? false),
    professorFlagCleared: Boolean(data.professorFlagCleared ?? false),
    professorFlagNote:
      typeof data.professorFlagNote === 'string' ? data.professorFlagNote : '',
    professorReviewedAtMs:
      typeof data.professorReviewedAtMs === 'number' ? data.professorReviewedAtMs : undefined,
  };
}

function mapViolationDoc(
  id: string,
  attemptId: string,
  data: Record<string, unknown>
): AttemptViolation {
  const validTypes = new Set<ViolationType>([
    'tab_switch',
    'window_blur',
    'fullscreen_exit',
    'copy',
    'paste',
    'cut',
    'right_click',
    'shortcut_blocked',
    'page_reload',
    'multi_session',
    'connection_gap',
    'no_face',
    'multiple_faces',
    'looking_away',
    'camera_blocked',
    'camera_lost',
    'camera_unavailable',
  ]);
  const type: ViolationType =
    typeof data.type === 'string' && validTypes.has(data.type as ViolationType)
      ? (data.type as ViolationType)
      : 'tab_switch';
  const severity: ViolationSeverity | undefined =
    data.severity === 'low' || data.severity === 'medium' || data.severity === 'high'
      ? data.severity
      : undefined;
  const timestampMs = toMillis(data.timestampMs ?? data.timestamp);

  return {
    id,
    attemptId,
    testId: typeof data.testId === 'string' ? data.testId : '',
    studentId: typeof data.studentId === 'string' ? data.studentId : '',
    professorId: typeof data.professorId === 'string' ? data.professorId : '',
    type,
    severity,
    label: typeof data.label === 'string' && data.label ? data.label : VIOLATION_LABELS[type],
    details: typeof data.details === 'string' && data.details ? data.details : undefined,
    questionNumber: typeof data.questionNumber === 'number' ? data.questionNumber : 1,
    strikeNumber: typeof data.strikeNumber === 'number' ? data.strikeNumber : 1,
    snapshotId: typeof data.snapshotId === 'string' && data.snapshotId ? data.snapshotId : undefined,
    timestampMs,
    timestampIso: new Date(timestampMs).toISOString(),
  };
}

function applyAttemptOrdering(
  questions: PublicQuestion[],
  attempt: TestAttempt
): PublicQuestion[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const orderedIds =
    attempt.questionOrder.length > 0
      ? attempt.questionOrder.filter((id) => byId.has(id))
      : questions.map((q) => q.id);

  // Append any question missing from order
  questions.forEach((q) => {
    if (!orderedIds.includes(q.id)) orderedIds.push(q.id);
  });

  return orderedIds.map((id) => {
    const q = byId.get(id)!;
    const optOrder = attempt.optionOrders[id];
    if (!optOrder || optOrder.length === 0 || q.options.length === 0) {
      return q;
    }
    const optById = new Map(q.options.map((o) => [o.id, o]));
    const orderedOpts = optOrder
      .map((oId) => optById.get(oId))
      .filter((o): o is NonNullable<typeof o> => Boolean(o));
    q.options.forEach((o) => {
      if (!orderedOpts.some((x) => x.id === o.id)) orderedOpts.push(o);
    });
    return { ...q, options: orderedOpts };
  });
}

export const attemptService = {
  async getStudentAttemptsForTest(testId: string, studentId: string): Promise<TestAttempt[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.getStudentAttemptsForTest(testId);
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDocs(
        query(collection(db, 'attempts'), where('studentId', '==', studentId))
      );
      return snap.docs
        .map((d) => mapAttemptDoc(d.id, d.data() as Record<string, unknown>))
        .filter((a) => a.testId === testId)
        .sort((a, b) => b.startedAtMs - a.startedAtMs);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'attempts');
    }
  },

  async listTestSubmissions(testId: string, professorId: string): Promise<TestAttempt[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.listTestSubmissions(testId);
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDocs(
        query(collection(db, 'attempts'), where('professorId', '==', professorId))
      );
      return snap.docs
        .map((d) => mapAttemptDoc(d.id, d.data() as Record<string, unknown>))
        .filter((a) => a.testId === testId)
        .sort((a, b) => (b.submittedAtMs ?? b.startedAtMs) - (a.submittedAtMs ?? a.startedAtMs));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'attempts');
    }
  },

  async listAllProfessorAttempts(professorId: string): Promise<TestAttempt[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.listAllProfessorAttempts();
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDocs(
        query(collection(db, 'attempts'), where('professorId', '==', professorId))
      );
      return snap.docs
        .map((d) => mapAttemptDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.submittedAtMs ?? b.startedAtMs) - (a.submittedAtMs ?? a.startedAtMs));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'attempts');
    }
  },

  async listProfessorIntegrityAlerts(professorId: string): Promise<IntegrityAlert[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.getIntegrityAlerts();
    }
    const attempts = await this.listAllProfessorAttempts(professorId);
    const alerts: IntegrityAlert[] = [];

    attempts.forEach((a) => {
      const vCount = a.violationCount ?? 0;
      const flagged = Boolean(a.professorFlagged);
      const cleared = Boolean(a.professorFlagCleared);
      if (vCount === 0 && !flagged) return;

      const integrityScore = a.integrityScore ?? 100;
      const riskLevel: RiskLevel =
        flagged && !cleared
          ? a.riskLevel === 'high'
            ? 'high'
            : 'medium'
          : (a.riskLevel ?? 'low');

      const baseReason = a.primaryViolationReason || (flagged ? 'Manually flagged by professor' : 'Proctoring event logged');
      const reasonText =
        vCount > 0
          ? `${baseReason} (${vCount} ${vCount === 1 ? 'warning' : 'warnings'})`
          : baseReason;

      alerts.push({
        id: a.id,
        attemptId: a.id,
        testId: a.testId,
        studentId: a.studentId,
        studentName: a.studentName,
        enrollmentId: a.studentEmail,
        testTitle: a.testTitle,
        integrityScore,
        riskScore: Math.max(0, 100 - integrityScore),
        riskLevel,
        primaryReason: reasonText,
        violationCount: vCount,
        flaggedAt: new Date(a.submittedAtMs ?? a.startedAtMs).toISOString(),
        reviewed: Boolean(cleared || a.professorReviewedAtMs),
        professorFlagged: flagged,
        professorFlagCleared: cleared,
        professorFlagNote: a.professorFlagNote || '',
        isSample: false,
      });
    });

    const severityRank: Record<RiskLevel, number> = { high: 3, medium: 2, low: 1 };
    return alerts.sort((a, b) => {
      const aActive = a.professorFlagCleared ? 0 : 1;
      const bActive = b.professorFlagCleared ? 0 : 1;
      if (bActive !== aActive) return bActive - aActive;
      if (severityRank[b.riskLevel] !== severityRank[a.riskLevel]) {
        return severityRank[b.riskLevel] - severityRank[a.riskLevel];
      }
      return new Date(b.flaggedAt).getTime() - new Date(a.flaggedAt).getTime();
    });
  },

  async listAttemptViolations(attemptId: string): Promise<AttemptViolation[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.listAttemptViolations(attemptId);
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDocs(collection(db, 'attempts', attemptId, 'violations'));
      return snap.docs
        .map((d) => mapViolationDoc(d.id, attemptId, d.data() as Record<string, unknown>))
        .sort((a, b) => a.timestampMs - b.timestampMs);
    } catch {
      // Non-fatal fallback if subcollection rules are not yet published
      return [];
    }
  },

  async listAttemptSnapshots(attemptId: string): Promise<AttemptSnapshot[]> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.listAttemptSnapshots(attemptId);
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDocs(collection(db, 'attempts', attemptId, 'snapshots'));
      return snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const timestampMs = toMillis(data.timestampMs ?? data.timestamp);
          return {
            id: d.id,
            attemptId,
            testId: typeof data.testId === 'string' ? data.testId : '',
            studentId: typeof data.studentId === 'string' ? data.studentId : '',
            professorId: typeof data.professorId === 'string' ? data.professorId : '',
            violationId:
              typeof data.violationId === 'string' && data.violationId
                ? data.violationId
                : undefined,
            violationType:
              typeof data.violationType === 'string'
                ? (data.violationType as ViolationType)
                : 'looking_away',
            label: typeof data.label === 'string' ? data.label : 'Monitoring event',
            dataUrl: typeof data.dataUrl === 'string' ? data.dataUrl : '',
            width: typeof data.width === 'number' ? data.width : 320,
            height: typeof data.height === 'number' ? data.height : 240,
            timestampMs,
            expiresAtMs:
              typeof data.expiresAtMs === 'number'
                ? data.expiresAtMs
                : timestampMs + 30 * 86400 * 1000,
          };
        })
        .filter((s) => s.dataUrl.startsWith('data:image/'))
        .sort((a, b) => a.timestampMs - b.timestampMs);
    } catch {
      // Non-fatal fallback for students or before snapshot rules are published
      return [];
    }
  },

  async saveAttemptSnapshot(params: {
    attemptId: string;
    testId: string;
    studentId: string;
    professorId: string;
    violationType: ViolationType;
    label: string;
    dataUrl: string;
    width: number;
    height: number;
    retentionDays: number;
  }): Promise<string> {
    if (triggerDemoWriteGuard('save monitoring snapshot')) {
      throw new DemoReadOnlyError('save monitoring snapshot');
    }
    const db = requireFirebaseDb();
    const timestampMs = Date.now();
    const expiresAtMs = timestampMs + Math.max(1, params.retentionDays) * 86400 * 1000;
    const docRef = await addDoc(collection(db, 'attempts', params.attemptId, 'snapshots'), {
      attemptId: params.attemptId,
      testId: params.testId,
      studentId: params.studentId,
      professorId: params.professorId,
      violationType: params.violationType,
      label: params.label,
      dataUrl: params.dataUrl,
      width: params.width,
      height: params.height,
      timestamp: serverTimestamp(),
      timestampMs,
      expiresAtMs,
    });
    return docRef.id;
  },

  async flushPendingViolations(attemptId: string): Promise<void> {
    const queue = pendingViolationQueues.get(attemptId);
    if (!queue) return;
    if (queue.timerId !== null) {
      clearTimeout(queue.timerId);
      queue.timerId = null;
    }
    const items = queue.items.splice(0, queue.items.length);
    if (items.length === 0) {
      pendingViolationQueues.delete(attemptId);
      return;
    }
    pendingViolationQueues.delete(attemptId);

    const db = requireFirebaseDb();
    const lastItem = items[items.length - 1];
    const latestSummary = lastItem.metrics;

    const commitWithSummary = async () => {
      const batch = writeBatch(db);
      for (const item of items) {
        const ref = doc(db, 'attempts', attemptId, 'violations', item.docId);
        batch.set(ref, item.payload);
      }
      batch.update(doc(db, 'attempts', attemptId), {
        violationCount: latestSummary.violationCount,
        tabSwitchCount: latestSummary.tabSwitchCount,
        integrityScore: latestSummary.integrityScore,
        riskLevel: latestSummary.riskLevel,
        primaryViolationReason: lastItem.label,
        lastSyncedAt: serverTimestamp(),
      });
      await batch.commit();
    };

    try {
      await commitWithSummary();
    } catch (error) {
      // Fallback: if rules block student writes to summary fields on attempts/{id},
      // still persist the immutable violation subcollection docs in one batch.
      console.warn('Batched violation + summary commit failed, retrying subcollection only:', error);
      try {
        const subOnlyBatch = writeBatch(db);
        for (const item of items) {
          const ref = doc(db, 'attempts', attemptId, 'violations', item.docId);
          subOnlyBatch.set(ref, item.payload);
        }
        await subOnlyBatch.commit();
      } catch (subErr) {
        console.warn('Could not write violation subcollection batch:', subErr);
      }
    }

    for (const item of items) {
      if (
        isStrikeCountableViolation(item.type) &&
        (item.metrics.riskLevel === 'high' || item.strikeNumber >= 2)
      ) {
        testService
          .createNotification({
            userId: item.professorId,
            title: `Integrity alert — ${item.studentName}`,
            message: `${item.label} logged (warning ${item.strikeNumber}) during ${item.testTitle}.`,
            category: 'integrity',
          })
          .catch(() => {});
      }
    }
  },

  async logViolation(params: {
    attemptId: string;
    testId: string;
    testTitle: string;
    studentId: string;
    studentName: string;
    professorId: string;
    type: ViolationType;
    severity?: ViolationSeverity;
    details?: string;
    questionNumber: number;
    strikeNumber: number;
    snapshotId?: string;
    allViolationTypesSoFar: ViolationType[];
  }): Promise<{
    violation: AttemptViolation;
    integrityScore: number;
    riskLevel: RiskLevel;
  }> {
    if (triggerDemoWriteGuard('log proctoring violation')) {
      throw new DemoReadOnlyError('log proctoring violation');
    }
    const db = requireFirebaseDb();
    const label = VIOLATION_LABELS[params.type];
    const timestampMs = Date.now();
    const metrics = computeIntegrityMetrics(
      params.allViolationTypesSoFar.map((t) => ({ type: t }))
    );
    const createdId = doc(collection(db, 'attempts', params.attemptId, 'violations')).id;

    const entry: PendingViolationItem = {
      docId: createdId,
      type: params.type,
      label,
      strikeNumber: params.strikeNumber,
      professorId: params.professorId,
      studentName: params.studentName,
      testTitle: params.testTitle,
      metrics,
      payload: {
        attemptId: params.attemptId,
        testId: params.testId,
        studentId: params.studentId,
        professorId: params.professorId,
        type: params.type,
        ...(params.severity ? { severity: params.severity } : {}),
        label,
        details: params.details || '',
        questionNumber: params.questionNumber,
        strikeNumber: params.strikeNumber,
        ...(params.snapshotId ? { snapshotId: params.snapshotId } : {}),
        timestamp: serverTimestamp(),
        timestampMs,
      },
    };

    let queue = pendingViolationQueues.get(params.attemptId);
    if (!queue) {
      queue = { items: [], timerId: null };
      pendingViolationQueues.set(params.attemptId, queue);
    }
    queue.items.push(entry);

    if (queue.timerId === null) {
      queue.timerId = setTimeout(() => {
        void attemptService.flushPendingViolations(params.attemptId);
      }, VIOLATION_BATCH_WINDOW_MS);
    }

    return {
      violation: {
        id: createdId,
        attemptId: params.attemptId,
        testId: params.testId,
        studentId: params.studentId,
        professorId: params.professorId,
        type: params.type,
        severity: params.severity,
        label,
        details: params.details,
        questionNumber: params.questionNumber,
        strikeNumber: params.strikeNumber,
        snapshotId: params.snapshotId,
        timestampMs,
        timestampIso: new Date(timestampMs).toISOString(),
      },
      integrityScore: metrics.integrityScore,
      riskLevel: metrics.riskLevel,
    };
  },

  async updateProfessorIntegrityReview(
    attemptId: string,
    payload: { flagged: boolean; cleared: boolean; note: string }
  ): Promise<void> {
    if (triggerDemoWriteGuard('update integrity flag')) {
      throw new DemoReadOnlyError('update integrity flag');
    }
    const db = requireFirebaseDb();
    try {
      await updateDoc(doc(db, 'attempts', attemptId), {
        professorFlagged: payload.flagged,
        professorFlagCleared: payload.cleared,
        professorFlagNote: payload.note.trim(),
        professorReviewedAtMs: Date.now(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `attempts/${attemptId}`);
    }
  },

  async startOrResumeAttempt(params: {
    test: TestItem;
    student: UserProfile;
  }): Promise<{ attempt: TestAttempt; resumed: boolean }> {
    if (triggerDemoWriteGuard('start a test attempt')) {
      throw new DemoReadOnlyError('start a test attempt');
    }
    const { test, student } = params;
    const db = requireFirebaseDb();

    if (!test.published) {
      throw new Error('This assessment has not been published yet.');
    }

    const existing = await this.getStudentAttemptsForTest(test.id, student.uid);
    const activeAttempt = existing.find((a) => a.status === 'in_progress');
    if (activeAttempt) {
      return { attempt: activeAttempt, resumed: true };
    }

    const effectiveStatus = computeEffectiveTestStatus(test);
    if (effectiveStatus === 'scheduled') {
      throw new Error('This assessment has not started yet. Check the scheduled start time.');
    }
    if (effectiveStatus === 'completed') {
      throw new Error('This assessment window has already closed.');
    }

    if (existing.length >= test.settings.attemptLimit) {
      throw new Error(
        `You have used all ${test.settings.attemptLimit} allowed ${
          test.settings.attemptLimit === 1 ? 'attempt' : 'attempts'
        } for this test.`
      );
    }

    const publicQuestions = await testService.getTestQuestionsPublic(test.id);
    if (publicQuestions.length === 0) {
      throw new Error('This test does not have any questions yet.');
    }

    const questionOrder = test.settings.shuffleQuestions
      ? shuffleArray(publicQuestions.map((q) => q.id))
      : publicQuestions.map((q) => q.id);

    const optionOrders: Record<string, string[]> = {};
    if (test.settings.shuffleOptions) {
      publicQuestions.forEach((q) => {
        if (q.type === 'mcq' || q.type === 'multi_select') {
          optionOrders[q.id] = shuffleArray(q.options.map((o) => o.id));
        }
      });
    }

    const attemptRef = doc(collection(db, 'attempts'));
    try {
      // Record student join on test document (best-effort if rules allow)
      const alreadyJoined = (test.joinedStudentIds ?? []).includes(student.uid);
      if (!alreadyJoined) {
        await updateDoc(doc(db, 'tests', test.id), {
          joinedStudentIds: arrayUnion(student.uid),
          enrolledCount: increment(1),
        }).catch(() => {
          // Non-blocking if strict rules restrict student writes to tests/{id}
        });
      }

      const initialSessionId = generateSessionId();

      await setDoc(attemptRef, {
        testId: test.id,
        testTitle: test.title,
        testCode: test.code,
        subject: test.subject,
        professorId: test.professorId,
        studentId: student.uid,
        studentName: student.name,
        studentEmail: student.email,
        attemptNumber: existing.length + 1,
        status: 'in_progress',
        startedAt: serverTimestamp(),
        lastSyncedAt: serverTimestamp(),
        lastSeen: serverTimestamp(),
        sessionId: initialSessionId,
        durationMinutes: test.settings.durationMinutes,
        questionOrder,
        optionOrders,
        answers: {},
        flaggedQuestionIds: [],
        score: 0,
        totalMarks: test.totalMarks,
        percentage: 0,
        passed: false,
        correctCount: 0,
        wrongCount: 0,
        skippedCount: publicQuestions.length,
        pendingReviewCount: 0,
        questionGrades: {},
        showResultMode: test.settings.showResultMode,
        resultPublishedToStudent: false,
        proctoringEnabled: Boolean(test.proctoring.enabled),
        violationCount: 0,
        tabSwitchCount: 0,
        integrityScore: 100,
        riskLevel: 'low',
        primaryViolationReason: '',
        professorFlagged: false,
        professorFlagCleared: false,
        professorFlagNote: '',
      });

      const freshSnap = await getDocFromServer(attemptRef).catch(() => getDoc(attemptRef));
      const freshData = (freshSnap.data() as Record<string, unknown>) ?? {};
      const rawStartedAt = freshData.startedAt;
      const startedAtTs = rawStartedAt instanceof Timestamp ? rawStartedAt : null;
      const startedAtMs = toMillis(rawStartedAt);
      const serverEndsAt = startedAtTs
        ? new Timestamp(
            startedAtTs.seconds + test.settings.durationMinutes * 60,
            startedAtTs.nanoseconds
          )
        : Timestamp.fromMillis(startedAtMs + test.settings.durationMinutes * 60_000);

      // Seal server-anchored endsAt once immediately after server startedAt is known
      if (!freshData.endsAt && startedAtTs) {
        await updateDoc(attemptRef, {
          endsAt: serverEndsAt,
        }).catch(() => {});
      }

      const attempt = mapAttemptDoc(freshSnap.id, {
        ...freshData,
        endsAt: freshData.endsAt ?? serverEndsAt,
      });
      return { attempt, resumed: false };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `attempts/${attemptRef.id}`);
    }
  },

  async loadAttemptSession(attemptId: string): Promise<{
    attempt: TestAttempt;
    test: TestItem;
    questions: PublicQuestion[];
    serverOffsetMs: number;
  }> {
    const db = requireFirebaseDb();
    const attemptRef = doc(db, 'attempts', attemptId);
    try {
      const initialSnap = await getDoc(attemptRef);
      if (!initialSnap.exists()) {
        throw new Error('Assessment attempt not found.');
      }

      let rawData = initialSnap.data() as Record<string, unknown>;
      let serverOffsetMs = 0;

      // Refresh server timestamp to anchor client clock against Firestore server time
      if (rawData.status === 'in_progress') {
        await updateDoc(attemptRef, { lastSyncedAt: serverTimestamp() }).catch(() => {});
        const serverSnap = await getDocFromServer(attemptRef).catch(() => getDoc(attemptRef));
        if (serverSnap.exists()) {
          rawData = serverSnap.data() as Record<string, unknown>;
          if (rawData.lastSyncedAt) {
            serverOffsetMs = toMillis(rawData.lastSyncedAt) - Date.now();
          }
        }
      }

      const attempt = mapAttemptDoc(attemptId, rawData);
      const test = await testService.getTestById(attempt.testId);
      if (!test) {
        throw new Error('The test associated with this attempt could not be found.');
      }

      const publicQuestions = await testService.getTestQuestionsPublic(test.id);
      const orderedQuestions = applyAttemptOrdering(publicQuestions, attempt);

      return { attempt, test, questions: orderedQuestions, serverOffsetMs };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `attempts/${attemptId}`);
    }
  },

  async saveAttemptProgress(
    attemptId: string,
    patch: {
      answers: Record<string, AttemptAnswer>;
      flaggedQuestionIds: string[];
    }
  ): Promise<void> {
    if (triggerDemoWriteGuard('save attempt progress')) {
      throw new DemoReadOnlyError('save attempt progress');
    }
    const db = requireFirebaseDb();
    try {
      await updateDoc(doc(db, 'attempts', attemptId), {
        answers: patch.answers,
        flaggedQuestionIds: patch.flaggedQuestionIds,
        lastSyncedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `attempts/${attemptId}`);
    }
  },

  async claimAttemptSession(attemptId: string, sessionId: string): Promise<void> {
    if (isDemoModeActive()) return;
    const db = requireFirebaseDb();
    await updateDoc(doc(db, 'attempts', attemptId), {
      sessionId,
      lastSeen: serverTimestamp(),
    });
  },

  async sendAttemptHeartbeat(attemptId: string, sessionId: string): Promise<{ superseded: boolean }> {
    if (isDemoModeActive()) return { superseded: false };
    const db = requireFirebaseDb();
    const attemptRef = doc(db, 'attempts', attemptId);
    const snap = await getDocFromServer(attemptRef).catch(() => getDoc(attemptRef));
    if (!snap.exists()) return { superseded: false };
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== 'in_progress') return { superseded: false };
    if (typeof data.sessionId === 'string' && data.sessionId && data.sessionId !== sessionId) {
      return { superseded: true };
    }
    await updateDoc(attemptRef, {
      lastSeen: serverTimestamp(),
    });
    return { superseded: false };
  },

  subscribeAttemptSession(
    attemptId: string,
    onUpdate: (info: { sessionId?: string; status?: AttemptStatus; lastSeenMs?: number }) => void
  ): () => void {
    if (isDemoModeActive()) return () => {};
    const db = requireFirebaseDb();
    return onSnapshot(
      doc(db, 'attempts', attemptId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        onUpdate({
          sessionId: typeof data.sessionId === 'string' && data.sessionId ? data.sessionId : undefined,
          status:
            data.status === 'submitted' ||
            data.status === 'auto_submitted' ||
            data.status === 'evaluated'
              ? data.status
              : 'in_progress',
          lastSeenMs: data.lastSeen ? toMillis(data.lastSeen) : undefined,
        });
      },
      () => {
        // Non-fatal listener error
      }
    );
  },

  async submitAttempt(params: {
    attemptId: string;
    answers: Record<string, AttemptAnswer>;
    flaggedQuestionIds: string[];
    autoSubmitted: boolean;
    autoSubmitReason?: string;
  }): Promise<TestAttempt> {
    if (triggerDemoWriteGuard('submit an assessment')) {
      throw new DemoReadOnlyError('submit an assessment');
    }
    const db = requireFirebaseDb();
    const attemptRef = doc(db, 'attempts', params.attemptId);

    // Flush any queued proctoring events before locking the attempt
    await this.flushPendingViolations(params.attemptId);

    try {
      const snap = await getDoc(attemptRef);
      if (!snap.exists()) {
        throw new Error('Attempt not found.');
      }
      const existing = mapAttemptDoc(snap.id, snap.data() as Record<string, unknown>);
      if (existing.status !== 'in_progress') {
        return existing;
      }

      // Step 1: Lock attempt immediately so answers are immutable after submission
      const lockStatus: AttemptStatus = params.autoSubmitted ? 'auto_submitted' : 'submitted';
      await updateDoc(attemptRef, {
        answers: params.answers,
        flaggedQuestionIds: params.flaggedQuestionIds,
        status: lockStatus,
        ...(params.autoSubmitReason ? { autoSubmitReason: params.autoSubmitReason } : {}),
        submittedAt: serverTimestamp(),
      });

      const lockedSnap = await getDocFromServer(attemptRef).catch(() => getDoc(attemptRef));
      const lockedAttempt = mapAttemptDoc(
        lockedSnap.id,
        (lockedSnap.data() as Record<string, unknown>) ?? {}
      );
      const submittedAtMs = lockedAttempt.submittedAtMs ?? Date.now();
      const timeTakenSeconds = Math.max(
        1,
        Math.min(
          lockedAttempt.durationMinutes * 60,
          Math.round((submittedAtMs - lockedAttempt.startedAtMs) / 1000)
        )
      );

      // Step 2: Load test & questions, then attempt objective auto-grading via answerKey
      const [test, publicQuestions] = await Promise.all([
        testService.getTestById(lockedAttempt.testId),
        testService.getTestQuestionsPublic(lockedAttempt.testId),
      ]);

      let answerKey: Record<string, QuestionAnswerKeyEntry> | null = null;
      try {
        answerKey = await testService.getTestAnswerKey(lockedAttempt.testId);
      } catch {
        // Strict server-only rules block client answerKey read; professor grading view will evaluate.
        answerKey = null;
      }

      if (answerKey && test) {
        const graded = gradeAttempt({
          questions: publicQuestions,
          answerKey,
          answers: params.answers,
          negativeMarkingEnabled: test.settings.negativeMarking,
          passingMarks: test.settings.passingMarks,
        });

        const finalStatus: AttemptStatus = graded.hasPendingReview ? lockStatus : 'evaluated';
        const showResultToStudent =
          test.settings.showResultMode === 'immediate' || !graded.hasPendingReview;

        const updatePayload = {
          status: finalStatus,
          timeTakenSeconds,
          score: graded.score,
          totalMarks: graded.totalMarks,
          percentage: graded.percentage,
          passed: graded.passed,
          correctCount: graded.correctCount,
          wrongCount: graded.wrongCount,
          skippedCount: graded.skippedCount,
          pendingReviewCount: graded.pendingReviewCount,
          questionGrades: graded.questionGrades,
          showResultMode: test.settings.showResultMode,
          resultPublishedToStudent: showResultToStudent,
        };

        await updateDoc(attemptRef, updatePayload);

        // Upsert results/{attemptId} summary for Professor & Student dashboards
        await setDoc(doc(db, 'results', params.attemptId), {
          attemptId: params.attemptId,
          testId: test.id,
          testTitle: test.title,
          subject: test.subject,
          professorId: test.professorId,
          studentId: lockedAttempt.studentId,
          studentName: lockedAttempt.studentName,
          enrollmentId: lockedAttempt.studentEmail,
          score: graded.score,
          totalMarks: graded.totalMarks,
          percentage: graded.percentage,
          passed: graded.passed,
          status: graded.hasPendingReview ? 'pending_eval' : 'evaluated',
          tabSwitches: lockedAttempt.tabSwitchCount ?? 0,
          violationCount: lockedAttempt.violationCount ?? 0,
          integrityScore: lockedAttempt.integrityScore ?? 100,
          riskLevel: lockedAttempt.riskLevel ?? 'low',
          topicBreakdown: graded.topicBreakdown,
          publishedAt: serverTimestamp(),
        }).catch(() => {});

        // Best-effort increment submittedCount on test doc
        await updateDoc(doc(db, 'tests', test.id), {
          submittedCount: increment(1),
        }).catch(() => {});

        return {
          ...lockedAttempt,
          ...updatePayload,
          answers: params.answers,
          flaggedQuestionIds: params.flaggedQuestionIds,
        };
      }

      // Fallback when answerKey is strictly server-private: lock as submitted pending review.
      // Best-effort metadata update (hardened rules lock pendingReviewCount/resultPublishedToStudent to professors).
      await updateDoc(attemptRef, {
        timeTakenSeconds,
        pendingReviewCount: publicQuestions.length,
        resultPublishedToStudent: false,
      }).catch(() => {});

      return {
        ...lockedAttempt,
        timeTakenSeconds,
        answers: params.answers,
        flaggedQuestionIds: params.flaggedQuestionIds,
        pendingReviewCount: publicQuestions.length,
        resultPublishedToStudent: false,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `attempts/${params.attemptId}`);
    }
  },

  async loadResultDetail(
    attemptId: string,
    viewerRole: 'professor' | 'student'
  ): Promise<{
    attempt: TestAttempt;
    test: TestItem;
    questions: PublicQuestion[];
    answerKey: Record<string, QuestionAnswerKeyEntry> | null;
  }> {
    if (isDemoModeActive()) {
      const { demoService } = await import('../features/demo/demoService');
      return demoService.loadResultDetail(attemptId, viewerRole);
    }
    const db = requireFirebaseDb();
    try {
      const snap = await getDoc(doc(db, 'attempts', attemptId));
      if (!snap.exists()) {
        throw new Error('Submission not found.');
      }
      const attempt = mapAttemptDoc(snap.id, snap.data() as Record<string, unknown>);
      const [test, publicQuestions] = await Promise.all([
        testService.getTestById(attempt.testId),
        testService.getTestQuestionsPublic(attempt.testId),
      ]);
      if (!test) {
        throw new Error('Assessment not found.');
      }

      const orderedQuestions = applyAttemptOrdering(publicQuestions, attempt);

      const canViewKey =
        viewerRole === 'professor' ||
        (attempt.status !== 'in_progress' &&
          (test.settings.showResultMode === 'immediate' || attempt.status === 'evaluated'));

      let answerKey: Record<string, QuestionAnswerKeyEntry> | null = null;
      if (canViewKey) {
        try {
          answerKey = await testService.getTestAnswerKey(test.id);
        } catch {
          answerKey = null;
        }
      }

      return { attempt, test, questions: orderedQuestions, answerKey };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `attempts/${attemptId}`);
    }
  },

  async saveProfessorManualGrades(params: {
    attemptId: string;
    test: TestItem;
    questions: PublicQuestion[];
    answerKey: Record<string, QuestionAnswerKeyEntry>;
    attempt: TestAttempt;
    manualGrades: Record<string, { marksAwarded: number; feedback?: string }>;
  }): Promise<TestAttempt> {
    if (triggerDemoWriteGuard('save manual grades')) {
      throw new DemoReadOnlyError('save manual grades');
    }
    const db = requireFirebaseDb();
    const { attemptId, test, questions, answerKey, attempt, manualGrades } = params;

    const graded = gradeAttempt({
      questions,
      answerKey,
      answers: attempt.answers,
      negativeMarkingEnabled: test.settings.negativeMarking,
      passingMarks: test.settings.passingMarks,
      manualGrades,
      existingGrades: attempt.questionGrades,
    });

    const finalStatus: AttemptStatus = graded.hasPendingReview ? 'submitted' : 'evaluated';
    const updatePayload = {
      status: finalStatus,
      score: graded.score,
      totalMarks: graded.totalMarks,
      percentage: graded.percentage,
      passed: graded.passed,
      correctCount: graded.correctCount,
      wrongCount: graded.wrongCount,
      skippedCount: graded.skippedCount,
      pendingReviewCount: graded.pendingReviewCount,
      questionGrades: graded.questionGrades,
      resultPublishedToStudent: true,
    };

    try {
      await updateDoc(doc(db, 'attempts', attemptId), updatePayload);

      await setDoc(
        doc(db, 'results', attemptId),
        {
          attemptId,
          testId: test.id,
          testTitle: test.title,
          subject: test.subject,
          professorId: test.professorId,
          studentId: attempt.studentId,
          studentName: attempt.studentName,
          enrollmentId: attempt.studentEmail,
          score: graded.score,
          totalMarks: graded.totalMarks,
          percentage: graded.percentage,
          passed: graded.passed,
          status: graded.hasPendingReview ? 'pending_eval' : 'evaluated',
          topicBreakdown: graded.topicBreakdown,
          publishedAt: serverTimestamp(),
        },
        { merge: true }
      );

      // Recompute test averageScore across evaluated submissions
      const allSubmissions = await this.listTestSubmissions(test.id, test.professorId);
      const evaluated = allSubmissions.filter((s) => s.status === 'evaluated');
      if (evaluated.length > 0) {
        const avg = Math.round(
          evaluated.reduce((acc, s) => acc + s.percentage, 0) / evaluated.length
        );
        await testService.updateTestMetrics(test.id, {
          submittedCount: allSubmissions.filter((s) => s.status !== 'in_progress').length,
          averageScore: avg,
        });
      }

      return { ...attempt, ...updatePayload };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `attempts/${attemptId}`);
    }
  },

  async saveAiGradeSuggestion(params: {
    attemptId: string;
    questionId: string;
    questionType: QuestionGradeDetail['type'];
    maxMarks: number;
    existingGrade?: QuestionGradeDetail;
    suggestion: AiGradeSuggestionMeta;
  }): Promise<QuestionGradeDetail> {
    if (triggerDemoWriteGuard('save an AI grading suggestion')) {
      throw new DemoReadOnlyError('save an AI grading suggestion');
    }
    const db = requireFirebaseDb();
    const base: QuestionGradeDetail = params.existingGrade ?? {
      questionId: params.questionId,
      type: params.questionType,
      outcome: 'pending_review',
      marksAwarded: 0,
      maxMarks: params.maxMarks,
      negativeApplied: 0,
      evaluatedBy: 'pending',
    };
    const nextDetail: QuestionGradeDetail = {
      ...base,
      aiSuggested: params.suggestion,
    };

    try {
      await updateDoc(doc(db, 'attempts', params.attemptId), {
        [`questionGrades.${params.questionId}`]: nextDetail,
      });
      return nextDetail;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `attempts/${params.attemptId}`);
    }
  },
};
