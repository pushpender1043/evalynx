import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptDetectionIntervalMs,
  computeSnapshotQuota,
  createWebcamViolationStateMachine,
  evaluateFrameBrightnessStats,
  getWebcamThresholds,
  getWebcamViolationSeverity,
  isFrameBlocked,
  isLookingAwayFrame,
  resolveWebcamMode,
} from './webcamPolicy';

test('resolveWebcamMode handles explicit modes and legacy webcamEnabled flag', () => {
  assert.equal(resolveWebcamMode(undefined), 'off');
  assert.equal(resolveWebcamMode({ webcamEnabled: false }), 'off');
  assert.equal(resolveWebcamMode({ webcamEnabled: true }), 'optional');
  assert.equal(resolveWebcamMode({ webcamEnabled: true, webcamMode: 'required' }), 'required');
  assert.equal(resolveWebcamMode({ webcamEnabled: true, webcamMode: 'off' }), 'off');
});

test('evaluateFrameBrightnessStats and isFrameBlocked detect covered/uniform frames', () => {
  const blackFrame = new Uint8ClampedArray(64 * 4).fill(0);
  const blackStats = evaluateFrameBrightnessStats(blackFrame);
  const thresholds = getWebcamThresholds('normal');
  assert.equal(isFrameBlocked(blackStats, thresholds), true);

  // Checkerboard of dark and bright pixels has high mean and high std dev
  const varied = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < 64; i += 1) {
    const val = i % 2 === 0 ? 40 : 210;
    varied[i * 4] = val;
    varied[i * 4 + 1] = val;
    varied[i * 4 + 2] = val;
    varied[i * 4 + 3] = 255;
  }
  const variedStats = evaluateFrameBrightnessStats(varied);
  assert.equal(isFrameBlocked(variedStats, thresholds), false);
});

test('isLookingAwayFrame ignores brief/small glances and detects large pose or gaze offsets', () => {
  const thresholds = getWebcamThresholds('normal');
  assert.equal(
    isLookingAwayFrame({ yawDeg: 10, pitchDeg: 8 }, { horizontal: 0.08, vertical: 0.05 }, thresholds),
    false
  );
  assert.equal(
    isLookingAwayFrame({ yawDeg: 34, pitchDeg: 5 }, null, thresholds),
    true
  );
  assert.equal(
    isLookingAwayFrame({ yawDeg: 5, pitchDeg: 5 }, { horizontal: 0.3, vertical: 0.02 }, thresholds),
    true
  );
  assert.equal(
    isLookingAwayFrame({ yawDeg: 5, pitchDeg: 5 }, { horizontal: 0.0, vertical: 0.25 }, thresholds),
    true
  );
});

test('state machine enforces duration thresholds and 10s cooldown per type', () => {
  const thresholds = getWebcamThresholds('normal');
  const sm = createWebcamViolationStateMachine(thresholds);

  // No face starts at t=0; 3s is below 4s threshold
  assert.equal(sm.evaluate({ timestampMs: 0, faceCount: 0 }).length, 0);
  assert.equal(sm.evaluate({ timestampMs: 3_000, faceCount: 0 }).length, 0);

  // Crosses 4s -> triggers low severity first time
  const firstNoFace = sm.evaluate({ timestampMs: 4_100, faceCount: 0 });
  assert.equal(firstNoFace.length, 1);
  assert.equal(firstNoFace[0].type, 'no_face');
  assert.equal(firstNoFace[0].severity, 'low');

  // Inside 10s cooldown -> suppressed
  assert.equal(sm.evaluate({ timestampMs: 9_000, faceCount: 0 }).length, 0);

  // After cooldown -> second occurrence escalates to medium
  const secondNoFace = sm.evaluate({ timestampMs: 14_200, faceCount: 0 });
  assert.equal(secondNoFace.length, 1);
  assert.equal(secondNoFace[0].severity, 'medium');

  // Multiple faces triggers high severity after 2s
  assert.equal(sm.evaluate({ timestampMs: 20_000, faceCount: 2 }).length, 0);
  const multi = sm.evaluate({ timestampMs: 22_100, faceCount: 2 });
  assert.equal(multi.length, 1);
  assert.equal(multi[0].type, 'multiple_faces');
  assert.equal(multi[0].severity, 'high');
});

test('looking_away ignores brief glances and escalates severity with duration', () => {
  const thresholds = getWebcamThresholds('normal');
  const sm = createWebcamViolationStateMachine(thresholds);

  // Brief glance (2s) then back to center -> ignored
  assert.equal(
    sm.evaluate({ timestampMs: 0, faceCount: 1, headPose: { yawDeg: 40, pitchDeg: 0 } }).length,
    0
  );
  assert.equal(
    sm.evaluate({ timestampMs: 2_000, faceCount: 1, headPose: { yawDeg: 2, pitchDeg: 0 } }).length,
    0
  );
  assert.equal(
    sm.evaluate({ timestampMs: 3_000, faceCount: 1, headPose: { yawDeg: 40, pitchDeg: 0 } }).length,
    0
  );
  assert.equal(
    sm.evaluate({ timestampMs: 5_000, faceCount: 1, headPose: { yawDeg: 40, pitchDeg: 0 } }).length,
    0
  );

  assert.equal(getWebcamViolationSeverity('looking_away', { durationMs: 4_500 }), 'low');
  assert.equal(getWebcamViolationSeverity('looking_away', { durationMs: 8_500 }), 'medium');
});

test('blocked camera suppresses duplicate no_face events', () => {
  const thresholds = getWebcamThresholds('normal');
  const sm = createWebcamViolationStateMachine(thresholds);
  const black = { meanLuma: 5, stdDevLuma: 2 };

  assert.equal(sm.evaluate({ timestampMs: 0, faceCount: 0, brightness: black }).length, 0);
  const events = sm.evaluate({ timestampMs: 3_100, faceCount: 0, brightness: black });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'camera_blocked');
  assert.equal(events[0].severity, 'medium');
});

test('adaptDetectionIntervalMs slows down on slow devices and stays within 3-5 Hz on fast ones', () => {
  assert.equal(adaptDetectionIntervalMs(250, 300), 420);
  assert.equal(adaptDetectionIntervalMs(250, 900), 1000);
  assert.equal(adaptDetectionIntervalMs(30, 260), 234);
  assert.equal(adaptDetectionIntervalMs(20, 200), 220);
});

test('computeSnapshotQuota enforces max 20 snapshots per attempt', () => {
  assert.deepEqual(computeSnapshotQuota(0), { allowed: true, remaining: 20 });
  assert.deepEqual(computeSnapshotQuota(19), { allowed: true, remaining: 1 });
  assert.deepEqual(computeSnapshotQuota(20), { allowed: false, remaining: 0 });
  assert.deepEqual(computeSnapshotQuota(25), { allowed: false, remaining: 0 });
});
