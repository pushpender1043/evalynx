import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANSWER_SAVE_DEBOUNCE_MS,
  ANSWER_SAVE_MIN_INTERVAL_MS,
  computeServerAnchoredRemainingSeconds,
  computeServerOffsetMs,
  CONNECTION_GAP_THRESHOLD_MS,
  createRateLimitedSaver,
  detectHeartbeatGap,
  formatWatermarkText,
  generateSessionId,
  HEARTBEAT_INTERVAL_MS,
  resolveProctoringPresetPolicy,
  serializeAttemptProgressSnapshot,
  VIOLATION_BATCH_WINDOW_MS,
} from './examSecurity';

test('generateSessionId produces unique prefixed session identifiers', () => {
  const a = generateSessionId();
  const b = generateSessionId();
  assert.match(a, /^sess-/);
  assert.notEqual(a, b);
});

test('server offset and anchored deadline countdown calculate accurate seconds', () => {
  const offset = computeServerOffsetMs(1_000_500, 1_000_000);
  assert.equal(offset, 500);
  assert.equal(computeServerAnchoredRemainingSeconds(1_060_000, 1_000_000), 60);
  assert.equal(computeServerAnchoredRemainingSeconds(1_000_100, 1_000_000), 1);
  assert.equal(computeServerAnchoredRemainingSeconds(999_000, 1_000_000), 0);
});

test('detectHeartbeatGap flags gaps strictly above threshold', () => {
  assert.equal(HEARTBEAT_INTERVAL_MS, 60_000);
  assert.equal(CONNECTION_GAP_THRESHOLD_MS, 150_000);
  assert.equal(ANSWER_SAVE_DEBOUNCE_MS, 5_000);
  assert.equal(ANSWER_SAVE_MIN_INTERVAL_MS, 5_000);
  assert.equal(VIOLATION_BATCH_WINDOW_MS, 3_000);
  assert.deepEqual(detectHeartbeatGap(undefined, 300_000), { isGap: false, gapSeconds: 0 });
  assert.deepEqual(detectHeartbeatGap(150_000, 300_000), { isGap: false, gapSeconds: 0 });
  assert.deepEqual(detectHeartbeatGap(100_000, 300_000), { isGap: true, gapSeconds: 200 });
});

test('serializeAttemptProgressSnapshot ignores updatedAtMs churn and detects real edits', () => {
  const base = serializeAttemptProgressSnapshot(
    {
      q2: { selectedOptionIds: ['b', 'a'], updatedAtMs: 100 },
      q1: { textAnswer: 'hello', updatedAtMs: 200 },
    },
    ['q2', 'q1']
  );
  const sameContent = serializeAttemptProgressSnapshot(
    {
      q1: { textAnswer: 'hello', updatedAtMs: 999 },
      q2: { selectedOptionIds: ['a', 'b'], updatedAtMs: 888 },
    },
    ['q1', 'q2', 'q1']
  );
  const changed = serializeAttemptProgressSnapshot(
    {
      q1: { textAnswer: 'hello world', updatedAtMs: 999 },
      q2: { selectedOptionIds: ['a', 'b'], updatedAtMs: 888 },
    },
    ['q1', 'q2']
  );
  assert.equal(base, sameContent);
  assert.notEqual(base, changed);
});

test('formatWatermarkText includes name, email prefix, short attempt id, and HH:MM', () => {
  const ts = new Date(2026, 5, 10, 9, 7, 0).getTime();
  const text = formatWatermarkText({
    name: 'Aarav Kulkarni',
    email: 'aarav.k@university.edu',
    attemptId: 'att-1234567890',
    nowMs: ts,
  });
  assert.equal(text, 'Aarav Kulkarni · aarav.k · att-1234 · 09:07');
});

test('resolveProctoringPresetPolicy enforces strict defaults cleanly', () => {
  const strict = resolveProctoringPresetPolicy('strict', {
    enabled: false,
    fullscreenRequired: false,
    maxTabSwitches: 3,
    blockCopyPaste: false,
    webcamEnabled: false,
    autoSubmitOnLimit: false,
  });
  assert.equal(strict.enabled, true);
  assert.equal(strict.preset, 'strict');
  assert.equal(strict.fullscreenRequired, true);
  assert.equal(strict.blockCopyPaste, true);
  assert.equal(strict.watermarkEnabled, true);
  assert.equal(strict.blurOnWindowBlur, true);
  assert.equal(strict.autoSubmitOnLimit, true);
});

test('createRateLimitedSaver debounces bursts and enforces minimum interval', async () => {
  let currentTime = 10_000;
  let calls = 0;
  const scheduled: Array<{ delay: number; fn: () => void }> = [];

  const saver = createRateLimitedSaver({
    debounceMs: 200,
    minIntervalMs: 1_000,
    now: () => currentTime,
    save: () => {
      calls += 1;
    },
    setTimer: (fn, ms) => {
      const entry = { delay: ms, fn };
      scheduled.push(entry);
      return entry as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (id) => {
      const idx = scheduled.indexOf(id as unknown as { delay: number; fn: () => void });
      if (idx >= 0) scheduled.splice(idx, 1);
    },
  });

  saver.schedule();
  saver.schedule();
  saver.schedule();
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 200);

  // Fire first save at t = 10_200
  currentTime = 10_200;
  scheduled.shift()!.fn();
  await Promise.resolve();
  assert.equal(calls, 1);

  // Next immediate edit should wait full minIntervalMs (1000ms)
  saver.schedule();
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 1_000);

  currentTime = 11_200;
  scheduled.shift()!.fn();
  await Promise.resolve();
  assert.equal(calls, 2);
});
