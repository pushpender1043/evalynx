import { useEffect, useRef, useState } from 'react';
import { Camera, Minimize2 } from 'lucide-react';
import { cn } from '../../../lib/utils';

export type WebcamStatusTone = 'ok' | 'warn' | 'loading' | 'lost';

interface WebcamSelfPreviewProps {
  stream: MediaStream | null;
  status: WebcamStatusTone;
  statusLabel: string;
}

/**
 * Calm ~120px rounded corner self-preview that can be dragged or minimised.
 * Uses a tiny mint/amber status dot — never a scary red recording badge.
 */
export function WebcamSelfPreview({ stream, status, statusLabel }: WebcamSelfPreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
  }>({ active: false, startX: 0, startY: 0, baseX: 0, baseY: 0 });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (stream) {
      video.srcObject = stream;
      void video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
    return () => {
      if (video) video.srcObject = null;
    };
  }, [stream, minimized]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseX: offset.x,
      baseY: offset.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const nextX = Math.max(-window.innerWidth + 160, Math.min(0, dragRef.current.baseX + (e.clientX - dragRef.current.startX)));
    const nextY = Math.max(-window.innerHeight + 160, Math.min(0, dragRef.current.baseY + (e.clientY - dragRef.current.startY)));
    setOffset({ x: nextX, y: nextY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const dotClass =
    status === 'ok'
      ? 'bg-[var(--semantic-mint)]'
      : status === 'loading'
        ? 'bg-[var(--accent-primary)] animate-pulse'
        : 'bg-[var(--semantic-amber)]';

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label={`Show camera preview (${statusLabel})`}
        data-testid="webcam-preview-minimized"
        className="clay-surface-sm fixed bottom-4 right-4 z-30 flex cursor-pointer items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
      >
        <span className={cn('h-2 w-2 rounded-full', dotClass)} aria-hidden="true" />
        <Camera className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
        <span>Camera</span>
      </button>
    );
  }

  return (
    <div
      data-testid="webcam-self-preview"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
      className="clay-surface-sm fixed bottom-4 right-4 z-30 w-[124px] cursor-grab select-none overflow-hidden rounded-[20px] p-1.5 active:cursor-grabbing"
    >
      <div className="relative h-[92px] w-full overflow-hidden rounded-[14px] bg-[var(--bg-surface-muted)]">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className="h-full w-full -scale-x-100 object-cover"
        />
        <span
          title={statusLabel}
          className={cn(
            'absolute left-2 top-2 h-2.5 w-2.5 rounded-full ring-2 ring-white/80 dark:ring-[var(--bg-surface)]',
            dotClass
          )}
        />
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setMinimized(true)}
          aria-label="Minimise camera preview"
          className="absolute right-1.5 top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-black/45 text-white transition hover:bg-black/65"
        >
          <Minimize2 className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1 truncate px-1 text-center text-[10px] font-semibold text-[var(--text-muted)]">
        {statusLabel}
      </p>
    </div>
  );
}
