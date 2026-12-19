import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardX,
  Eye,
  EyeOff,
  Flag,
  Keyboard,
  Maximize2,
  MonitorX,
  MousePointerClick,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  UserX,
  VideoOff,
  WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ClayBadge, ClayButton, ClayCard, Modal, ProgressRing } from '../../components/ui';
import { isWebcamViolationType } from '../../lib/webcamPolicy';
import { cn } from '../../lib/utils';
import type {
  AttemptSnapshot,
  AttemptViolation,
  RiskLevel,
  TestAttempt,
  ViolationSeverity,
  ViolationType,
} from '../../types';

interface ViolationTimelineCardProps {
  attempt: TestAttempt;
  violations: AttemptViolation[];
  snapshots?: AttemptSnapshot[];
  isReadOnlyDemo?: boolean;
  onSaveReview: (payload: { flagged: boolean; cleared: boolean; note: string }) => Promise<void>;
}

type TimelineFilter = 'all' | 'webcam' | 'focus' | 'clipboard' | 'session';

const FILTER_OPTIONS: Array<{ id: TimelineFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'webcam', label: 'Webcam' },
  { id: 'focus', label: 'Tab / Focus' },
  { id: 'clipboard', label: 'Clipboard / Keys' },
  { id: 'session', label: 'Session' },
];

const VIOLATION_ICONS: Record<ViolationType, typeof AlertTriangle> = {
  tab_switch: EyeOff,
  window_blur: EyeOff,
  fullscreen_exit: Maximize2,
  copy: ClipboardX,
  paste: ClipboardX,
  cut: ClipboardX,
  right_click: MousePointerClick,
  shortcut_blocked: Keyboard,
  page_reload: RefreshCw,
  multi_session: MonitorX,
  connection_gap: WifiOff,
  no_face: UserX,
  multiple_faces: Users,
  looking_away: Eye,
  camera_blocked: VideoOff,
  camera_lost: CameraOff,
  camera_unavailable: CameraOff,
};

function matchesFilter(type: ViolationType, filter: TimelineFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'webcam') return isWebcamViolationType(type);
  if (filter === 'focus') {
    return type === 'tab_switch' || type === 'window_blur' || type === 'fullscreen_exit';
  }
  if (filter === 'clipboard') {
    return (
      type === 'copy' ||
      type === 'paste' ||
      type === 'cut' ||
      type === 'right_click' ||
      type === 'shortcut_blocked'
    );
  }
  return type === 'page_reload' || type === 'multi_session' || type === 'connection_gap';
}

function getSeverityBadge(severity: ViolationSeverity): {
  label: string;
  tone: 'neutral' | 'amber' | 'coral';
} {
  if (severity === 'high') return { label: 'High Severity', tone: 'coral' };
  if (severity === 'medium') return { label: 'Medium Severity', tone: 'amber' };
  return { label: 'Low Severity', tone: 'neutral' };
}

function getRiskMeta(risk: RiskLevel): {
  label: string;
  tone: 'mint' | 'amber' | 'coral';
  accent: 'mint' | 'amber' | 'coral';
} {
  if (risk === 'high') {
    return { label: 'High Risk', tone: 'coral', accent: 'coral' };
  }
  if (risk === 'medium') {
    return { label: 'Medium Risk', tone: 'amber', accent: 'amber' };
  }
  return { label: 'Low Risk', tone: 'mint', accent: 'mint' };
}

export function ViolationTimelineCard({
  attempt,
  violations,
  snapshots = [],
  isReadOnlyDemo = false,
  onSaveReview,
}: ViolationTimelineCardProps) {
  const [note, setNote] = useState(attempt.professorFlagNote ?? '');
  const [savingAction, setSavingAction] = useState<'flag' | 'clear' | null>(null);
  const [activeFilter, setActiveFilter] = useState<TimelineFilter>('all');
  const [selectedSnapshot, setSelectedSnapshot] = useState<{
    snapshot: AttemptSnapshot;
    violation: AttemptViolation;
  } | null>(null);

  useEffect(() => {
    setNote(attempt.professorFlagNote ?? '');
  }, [attempt.id, attempt.professorFlagNote]);

  const snapshotById = useMemo(() => {
    const map = new Map<string, AttemptSnapshot>();
    snapshots.forEach((s) => map.set(s.id, s));
    return map;
  }, [snapshots]);

  const findSnapshotForViolation = (v: AttemptViolation): AttemptSnapshot | undefined => {
    if (v.snapshotId && snapshotById.has(v.snapshotId)) {
      return snapshotById.get(v.snapshotId);
    }
    if (!isWebcamViolationType(v.type)) return undefined;
    let best: AttemptSnapshot | undefined;
    let bestDelta = 5000;
    for (const s of snapshots) {
      if (s.violationType !== v.type) continue;
      const delta = Math.abs(s.timestampMs - v.timestampMs);
      if (delta <= bestDelta) {
        bestDelta = delta;
        best = s;
      }
    }
    return best;
  };

  const filteredViolations = useMemo(
    () => violations.filter((v) => matchesFilter(v.type, activeFilter)),
    [violations, activeFilter]
  );

  const integrityScore = attempt.integrityScore ?? 100;
  const riskLevel: RiskLevel = attempt.riskLevel ?? 'low';
  const riskMeta = getRiskMeta(riskLevel);
  const violationCount = Math.max(attempt.violationCount ?? 0, violations.length);

  const handleAction = async (mode: 'flag' | 'clear') => {
    setSavingAction(mode);
    try {
      await onSaveReview({
        flagged: mode === 'flag',
        cleared: mode === 'clear',
        note,
      });
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <ClayCard className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <ProgressRing
            value={integrityScore}
            size={68}
            strokeWidth={7}
            accent={riskMeta.accent}
            label="Session integrity score"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                Session Integrity &amp; Timeline
              </h2>
              <ClayBadge tone={riskMeta.tone}>{riskMeta.label}</ClayBadge>
              {attempt.professorFlagged && !attempt.professorFlagCleared && (
                <ClayBadge tone="coral">Flagged by Professor</ClayBadge>
              )}
              {attempt.professorFlagCleared && (
                <ClayBadge tone="mint">Flag Cleared</ClayBadge>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {attempt.proctoringEnabled
                ? `Monitored session · ${violationCount} ${
                    violationCount === 1 ? 'event' : 'events'
                  } logged · Integrity score ${integrityScore}/100`
                : 'Monitoring was not enabled for this assessment.'}
            </p>
          </div>
        </div>
      </div>

      {attempt.autoSubmitReason && (
        <div className="clay-inset flex items-start gap-2.5 rounded-[18px] bg-[var(--semantic-coral-soft)] px-4 py-3 text-xs text-[var(--semantic-coral-text)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Auto-submitted by monitoring policy</p>
            <p className="mt-0.5 text-[var(--text-primary)]">{attempt.autoSubmitReason}</p>
          </div>
        </div>
      )}

      {/* Timeline + Filter Chips */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Violation Timeline ({filteredViolations.length}
            {activeFilter !== 'all' ? ` of ${violations.length}` : ''})
          </p>

          {violations.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter monitoring events by type"
            >
              {FILTER_OPTIONS.map((opt) => {
                const count =
                  opt.id === 'all'
                    ? violations.length
                    : violations.filter((v) => matchesFilter(v.type, opt.id)).length;
                if (opt.id !== 'all' && count === 0) return null;
                const active = activeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setActiveFilter(opt.id)}
                    className={cn(
                      'cursor-pointer rounded-full px-3 py-1 text-[11px] font-semibold transition-all',
                      active
                        ? 'bg-[var(--accent-primary)] text-white shadow-[var(--shadow-clay-sm)]'
                        : 'clay-surface-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {opt.label} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {violations.length === 0 ? (
          <div className="clay-inset flex items-center gap-3 rounded-[18px] px-4 py-4 text-xs text-[var(--text-secondary)]">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-[var(--semantic-mint)]"
              aria-hidden="true"
            />
            <span>No monitoring violations were recorded during this attempt.</span>
          </div>
        ) : filteredViolations.length === 0 ? (
          <div className="clay-inset flex items-center gap-3 rounded-[18px] px-4 py-4 text-xs text-[var(--text-secondary)]">
            <Camera className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span>No events match this filter.</span>
          </div>
        ) : (
          <ol className="space-y-2.5" data-testid="violation-timeline-list">
            {filteredViolations.map((v) => {
              const Icon = VIOLATION_ICONS[v.type] ?? AlertTriangle;
              const snapshot = findSnapshotForViolation(v);
              const isWebcam = isWebcamViolationType(v.type);
              const severityBadge = v.severity
                ? getSeverityBadge(v.severity)
                : v.type === 'connection_gap' || v.type === 'camera_unavailable'
                  ? getSeverityBadge('low')
                  : v.type === 'multi_session' || v.type === 'multiple_faces'
                    ? getSeverityBadge('high')
                    : null;

              return (
                <li
                  key={v.id}
                  className="clay-inset flex flex-wrap items-start justify-between gap-3 rounded-[18px] px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] bg-[var(--semantic-amber-soft)] text-[var(--semantic-amber-text)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)]">
                          {v.label}
                        </span>
                        {severityBadge ? (
                          <ClayBadge tone={severityBadge.tone}>{severityBadge.label}</ClayBadge>
                        ) : (
                          <ClayBadge tone="amber">Warning #{v.strikeNumber}</ClayBadge>
                        )}
                        <ClayBadge tone="neutral">Q{v.questionNumber}</ClayBadge>
                        {isWebcam && <ClayBadge tone="purple">Webcam</ClayBadge>}
                      </div>
                      {v.details && (
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{v.details}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    {snapshot && (
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshot({ snapshot, violation: v })}
                        aria-label={`View snapshot for ${v.label}`}
                        className="group relative h-12 w-16 cursor-pointer overflow-hidden rounded-[10px] ring-1 ring-[var(--border-subtle)] transition hover:ring-2 hover:ring-[var(--accent-primary)]"
                      >
                        <img
                          src={snapshot.dataUrl}
                          alt={`Snapshot: ${v.label}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="sr-only">Enlarge snapshot</span>
                      </button>
                    )}
                    <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)]">
                      {new Date(v.timestampMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* Professor Flag / Clear Flag Review Controls */}
      <div className="clay-inset space-y-3 rounded-[20px] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Professor Integrity Decision
          </p>
          {attempt.professorReviewedAtMs && (
            <span className="text-[11px] text-[var(--text-muted)]">
              Updated{' '}
              {new Date(attempt.professorReviewedAtMs).toLocaleString([], {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </span>
          )}
        </div>

        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={isReadOnlyDemo}
          placeholder="Add an optional review note (e.g. verified accidental fullscreen exit, or flagged for academic review)..."
          data-testid="integrity-review-note"
          className="clay-surface-sm w-full rounded-[16px] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:ring-2 focus:ring-[var(--accent-primary)]/40 disabled:opacity-70"
        />

        <div className="flex flex-wrap items-center gap-2">
          <ClayButton
            variant="danger"
            size="sm"
            leftIcon={<Flag className="h-3.5 w-3.5" aria-hidden="true" />}
            loading={savingAction === 'flag'}
            disabled={isReadOnlyDemo}
            onClick={() => void handleAction('flag')}
          >
            Flag Submission
          </ClayButton>
          <ClayButton
            variant="secondary"
            size="sm"
            leftIcon={
              <CheckCircle2
                className="h-3.5 w-3.5 text-[var(--semantic-mint)]"
                aria-hidden="true"
              />
            }
            loading={savingAction === 'clear'}
            disabled={isReadOnlyDemo}
            onClick={() => void handleAction('clear')}
          >
            Clear Flag
          </ClayButton>
          {isReadOnlyDemo && (
            <span className="text-[11px] text-[var(--text-muted)]">Demo mode is read-only.</span>
          )}
        </div>
      </div>

      {/* Snapshot Enlarge Modal */}
      <Modal
        open={selectedSnapshot !== null}
        onClose={() => setSelectedSnapshot(null)}
        title={selectedSnapshot?.violation.label || 'Monitoring snapshot'}
        description={
          selectedSnapshot
            ? `Captured at ${new Date(selectedSnapshot.snapshot.timestampMs).toLocaleString()} · Question ${selectedSnapshot.violation.questionNumber}`
            : undefined
        }
      >
        {selectedSnapshot && (
          <div className="space-y-3">
            <div className="clay-inset overflow-hidden rounded-[18px] bg-[var(--bg-surface-muted)] p-2">
              <img
                src={selectedSnapshot.snapshot.dataUrl}
                alt={selectedSnapshot.violation.label}
                className="mx-auto max-h-[360px] w-auto rounded-[12px] object-contain"
              />
            </div>
            {selectedSnapshot.violation.details && (
              <p className="text-xs text-[var(--text-secondary)]">
                {selectedSnapshot.violation.details}
              </p>
            )}
            <p className="text-[11px] text-[var(--text-muted)]">
              On-device snapshot visible only to the owning professor. Automated signal only —
              please review in context before taking action. Scheduled expiry:{' '}
              {new Date(selectedSnapshot.snapshot.expiresAtMs).toLocaleDateString()}.
            </p>
            <div className="flex justify-end">
              <ClayButton
                variant="secondary"
                size="sm"
                onClick={() => setSelectedSnapshot(null)}
              >
                Close
              </ClayButton>
            </div>
          </div>
        )}
      </Modal>
    </ClayCard>
  );
}
