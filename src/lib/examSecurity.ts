import type { AttemptAnswer, ProctoringPolicy, ProctoringPreset } from '../types';

export const HEARTBEAT_INTERVAL_MS = 60_000;
export const CONNECTION_GAP_THRESHOLD_MS = 150_000;
export const ATTEMPT_DEADLINE_GRACE_MS = 30_000;
export const ANSWER_SAVE_DEBOUNCE_MS = 5_000;
export const ANSWER_SAVE_MIN_INTERVAL_MS = 5_000;
export const VIOLATION_BATCH_WINDOW_MS = 3_000;

/**
 * Produces a deterministic fingerprint of answer contents and flagged IDs,
 * ignoring transient `updatedAtMs` timestamps so no-op writes are skipped.
 */
export function serializeAttemptProgressSnapshot(
  answers: Record<string, AttemptAnswer>,
  flaggedQuestionIds: string[]
): string {
  const normalizedAnswers = Object.keys(answers)
    .sort()
    .map((qId) => {
      const entry = answers[qId];
      const options = entry?.selectedOptionIds ? [...entry.selectedOptionIds].sort() : undefined;
      const text = entry?.textAnswer ?? undefined;
      return [qId, options ?? null, text ?? null];
    });
  const normalizedFlags = [...new Set(flaggedQuestionIds)].sort();
  return JSON.stringify({ a: normalizedAnswers, f: normalizedFlags });
}

/**
 * Generates a unique per-tab session identifier for single-active-session enforcement.
 */
export function generateSessionId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `sess-${globalThis.crypto.randomUUID()}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  const rand2 = Math.random().toString(36).slice(2, 10);
  return `sess-${Date.now().toString(36)}-${rand}${rand2}`;
}

/**
 * Computes offset to add to client Date.now() to approximate Firestore server time.
 */
export function computeServerOffsetMs(serverTimeMs: number, clientNowMs: number): number {
  if (!Number.isFinite(serverTimeMs) || !Number.isFinite(clientNowMs)) return 0;
  return serverTimeMs - clientNowMs;
}

/**
 * Computes remaining whole seconds from an explicit server-anchored `endsAtMs` deadline.
 */
export function computeServerAnchoredRemainingSeconds(
  endsAtMs: number,
  nowServerMs: number
): number {
  if (!Number.isFinite(endsAtMs) || !Number.isFinite(nowServerMs)) return 0;
  return Math.max(0, Math.ceil((endsAtMs - nowServerMs) / 1000));
}

/**
 * Checks whether the elapsed time between the previous heartbeat and now exceeds the threshold.
 */
export function detectHeartbeatGap(
  lastSeenMs: number | undefined,
  nowMs: number,
  thresholdMs: number = CONNECTION_GAP_THRESHOLD_MS
): { isGap: boolean; gapSeconds: number } {
  if (!lastSeenMs || !Number.isFinite(lastSeenMs) || !Number.isFinite(nowMs)) {
    return { isGap: false, gapSeconds: 0 };
  }
  const delta = nowMs - lastSeenMs;
  if (delta <= thresholdMs) {
    return { isGap: false, gapSeconds: 0 };
  }
  return { isGap: true, gapSeconds: Math.round(delta / 1000) };
}

/**
 * Formats the dynamic exam watermark text: student name, email prefix, attempt ID, and HH:MM time.
 */
export function formatWatermarkText(input: {
  name: string;
  email: string;
  attemptId: string;
  nowMs?: number;
}): string {
  const cleanName = (input.name || 'Student').trim();
  const emailPrefix = (input.email || 'user').split('@')[0]?.trim() || 'user';
  const shortAttempt = (input.attemptId || '').slice(0, 8) || 'attempt';
  const date = new Date(input.nowMs ?? Date.now());
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${cleanName} · ${emailPrefix} · ${shortAttempt} · ${hh}:${mm}`;
}

/**
 * Resolves consistent proctoring settings when switching between Standard and Strict presets.
 */
export function resolveProctoringPresetPolicy(
  preset: ProctoringPreset,
  current: ProctoringPolicy
): ProctoringPolicy {
  if (preset === 'strict') {
    return {
      ...current,
      enabled: true,
      preset: 'strict',
      fullscreenRequired: true,
      blockCopyPaste: true,
      autoSubmitOnLimit: true,
      watermarkEnabled: true,
      blurOnWindowBlur: true,
      webcamEnabled: true,
      webcamMode: 'required',
      saveSnapshots: true,
      webcamSensitivity: 'strict',
      snapshotRetentionDays: current.snapshotRetentionDays ?? 30,
    };
  }
  return {
    ...current,
    enabled: true,
    preset: 'standard',
    fullscreenRequired: false,
    blockCopyPaste: true,
    autoSubmitOnLimit: current.autoSubmitOnLimit,
    watermarkEnabled: Boolean(current.watermarkEnabled),
    blurOnWindowBlur: true,
    webcamMode: current.webcamMode ?? (current.webcamEnabled ? 'optional' : 'off'),
    webcamEnabled: (current.webcamMode ?? (current.webcamEnabled ? 'optional' : 'off')) !== 'off',
    saveSnapshots: current.saveSnapshots ?? true,
    webcamSensitivity: current.webcamSensitivity ?? 'normal',
    snapshotRetentionDays: current.snapshotRetentionDays ?? 30,
  };
}

export interface RateLimitedSaverOptions {
  debounceMs: number;
  minIntervalMs: number;
  save: () => Promise<void> | void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface RateLimitedSaver {
  schedule: () => void;
  flush: () => Promise<void>;
  cancel: () => void;
}

/**
 * Debounces and rate-limits Firestore answer saves so rapid edits never hammer write rules.
 */
export function createRateLimitedSaver(options: RateLimitedSaverOptions): RateLimitedSaver {
  const {
    debounceMs,
    minIntervalMs,
    save,
    now = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = options;

  let timerId: ReturnType<typeof setTimeout> | null = null;
  let lastWriteAt = 0;
  let inFlight = false;
  let pendingAfterFlight = false;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  };

  const runNow = async () => {
    clearPendingTimer();
    if (inFlight) {
      pendingAfterFlight = true;
      return;
    }
    inFlight = true;
    lastWriteAt = now();
    try {
      await save();
    } finally {
      inFlight = false;
      if (pendingAfterFlight) {
        pendingAfterFlight = false;
        schedule();
      }
    }
  };

  const schedule = () => {
    clearPendingTimer();
    const elapsed = lastWriteAt === 0 ? minIntervalMs : now() - lastWriteAt;
    const throttleWait = Math.max(0, minIntervalMs - elapsed);
    const delay = Math.max(debounceMs, throttleWait);
    timerId = setTimer(() => {
      timerId = null;
      void runNow();
    }, delay);
  };

  const flush = async () => {
    clearPendingTimer();
    await runNow();
  };

  const cancel = () => {
    clearPendingTimer();
    pendingAfterFlight = false;
  };

  return { schedule, flush, cancel };
}
