import { useEffect, useMemo, useState } from 'react';
import { formatWatermarkText } from '../../lib/examSecurity';

interface ExamWatermarkProps {
  studentName: string;
  studentEmail: string;
  attemptId: string;
}

/**
 * Faint repeating diagonal watermark overlay over the exam screen.
 * Updates its timestamp every minute, ignores pointer events, and stays at ~5% opacity
 * in both light and dark modes so readability is never impaired.
 */
export function ExamWatermark({
  studentName,
  studentEmail,
  attemptId,
}: ExamWatermarkProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const watermarkText = useMemo(
    () =>
      formatWatermarkText({
        name: studentName,
        email: studentEmail,
        attemptId,
        nowMs,
      }),
    [studentName, studentEmail, attemptId, nowMs]
  );

  return (
    <div
      data-testid="exam-watermark"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 select-none overflow-hidden text-[var(--text-primary)] opacity-[0.05] dark:opacity-[0.055]"
    >
      <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="evalynx-exam-watermark-pattern"
            width="420"
            height="190"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-24)"
          >
            <text
              x="16"
              y="72"
              fill="currentColor"
              fontSize="14"
              fontWeight="700"
              letterSpacing="0.06em"
            >
              {watermarkText}
            </text>
            <text
              x="140"
              y="162"
              fill="currentColor"
              fontSize="13"
              fontWeight="600"
              letterSpacing="0.05em"
            >
              {watermarkText}
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#evalynx-exam-watermark-pattern)" />
      </svg>
    </div>
  );
}
