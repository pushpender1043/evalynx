import type { RiskLevel } from './result';

export type TestStatus = 'draft' | 'scheduled' | 'live' | 'completed';

export type TestCategory = 'DSA' | 'Aptitude' | 'Core CS' | 'Mathematics' | 'Coding';

export type ShowResultMode = 'immediate' | 'after_review';

export type ViolationType =
  | 'tab_switch'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'copy'
  | 'paste'
  | 'cut'
  | 'right_click'
  | 'shortcut_blocked'
  | 'page_reload'
  | 'multi_session'
  | 'connection_gap'
  | 'no_face'
  | 'multiple_faces'
  | 'looking_away'
  | 'camera_blocked'
  | 'camera_lost'
  | 'camera_unavailable';

export type ViolationSeverity = 'low' | 'medium' | 'high';

export type ProctoringPreset = 'standard' | 'strict';

export type WebcamMode = 'off' | 'optional' | 'required';

export type WebcamSensitivity = 'relaxed' | 'normal' | 'strict';

export interface ProctoringPolicy {
  enabled: boolean;
  preset?: ProctoringPreset;
  fullscreenRequired: boolean;
  maxTabSwitches: number;
  blockCopyPaste: boolean;
  webcamEnabled: boolean;
  webcamMode?: WebcamMode;
  saveSnapshots?: boolean;
  webcamSensitivity?: WebcamSensitivity;
  snapshotRetentionDays?: number;
  autoSubmitOnLimit: boolean;
  watermarkEnabled?: boolean;
  blurOnWindowBlur?: boolean;
}

export interface TestSettings {
  durationMinutes: number;
  startTime: string;
  endTime: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  negativeMarking: boolean;
  attemptLimit: number;
  showResultMode: ShowResultMode;
  passingMarks: number;
  showRankToStudents?: boolean;
  allowAiFeatures?: boolean;
  showFeedbackToStudents?: boolean;
}

export interface TestItem {
  id: string;
  title: string;
  subject: string;
  description?: string;
  instructions?: string;
  category: TestCategory;
  code: string;
  professorId: string;
  professorName: string;
  published: boolean;
  status: TestStatus;
  scheduledAt: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  totalMarks: number;
  passingMarks: number;
  questionCount: number;
  enrolledCount: number;
  submittedCount: number;
  averageScore?: number;
  joinedStudentIds?: string[];
  settings: TestSettings;
  proctoring: ProctoringPolicy;
  createdAt?: string;
  updatedAt?: string;
}

export interface AttemptAnswer {
  selectedOptionIds?: string[];
  textAnswer?: string;
  updatedAtMs: number;
}

export type AttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'evaluated';

export type AiConfidenceLevel = 'low' | 'medium' | 'high';

export interface AiGradeSuggestionMeta {
  marks: number;
  reasoning: string[];
  confidence: AiConfidenceLevel;
  model: string;
  suggestedAtMs: number;
}

export interface QuestionGradeDetail {
  questionId: string;
  type: 'mcq' | 'multi_select' | 'true_false' | 'short_answer' | 'long_answer';
  outcome: 'correct' | 'wrong' | 'skipped' | 'pending_review';
  marksAwarded: number;
  maxMarks: number;
  negativeApplied: number;
  feedback?: string;
  evaluatedBy: 'auto' | 'professor' | 'pending';
  aiSuggested?: AiGradeSuggestionMeta;
}

export interface AttemptViolation {
  id: string;
  attemptId: string;
  testId: string;
  studentId: string;
  professorId: string;
  type: ViolationType;
  severity?: ViolationSeverity;
  label: string;
  details?: string;
  questionNumber: number;
  strikeNumber: number;
  snapshotId?: string;
  timestampMs: number;
  timestampIso: string;
}

export interface AttemptSnapshot {
  id: string;
  attemptId: string;
  testId: string;
  studentId: string;
  professorId: string;
  violationId?: string;
  violationType: ViolationType;
  label: string;
  dataUrl: string;
  width: number;
  height: number;
  timestampMs: number;
  expiresAtMs: number;
}

export interface TestAttempt {
  id: string;
  testId: string;
  testTitle: string;
  testCode: string;
  subject: string;
  professorId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAtMs: number;
  endsAtMs?: number;
  durationMinutes: number;
  sessionId?: string;
  lastSeenMs?: number;
  submittedAtMs?: number;
  timeTakenSeconds?: number;
  questionOrder: string[];
  optionOrders: Record<string, string[]>;
  answers: Record<string, AttemptAnswer>;
  flaggedQuestionIds: string[];
  score: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  pendingReviewCount: number;
  questionGrades: Record<string, QuestionGradeDetail>;
  showResultMode: ShowResultMode;
  resultPublishedToStudent: boolean;
  // Day 3 Proctoring & Integrity fields
  proctoringEnabled?: boolean;
  violationCount?: number;
  tabSwitchCount?: number;
  integrityScore?: number;
  riskLevel?: RiskLevel;
  primaryViolationReason?: string;
  autoSubmitReason?: string;
  professorFlagged?: boolean;
  professorFlagCleared?: boolean;
  professorFlagNote?: string;
  professorReviewedAtMs?: number;
}
