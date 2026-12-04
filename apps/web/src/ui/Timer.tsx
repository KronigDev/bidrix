import { useEffect, useState } from 'react';
import { cx } from './cx.ts';

export interface TimerLike {
  kind: 'thinking' | 'answer';
  durationMs: number | null;
  deadlineAt: number | null;
  remainingMs: number | null;
  running: boolean;
  expired: boolean;
}

/** Restzeit in ms; serverOffsetMs = Serverzeit − Clientzeit. */
export function remainingOf(timer: TimerLike, serverOffsetMs: number, now = Date.now()): number | null {
  if (timer.expired) return 0;
  if (timer.running && timer.deadlineAt !== null)
    return Math.max(0, timer.deadlineAt - (now + serverOffsetMs));
  return timer.remainingMs;
}

export function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
}

interface TimerProps {
  timer: TimerLike;
  serverOffsetMs: number;
  label: string;
  className?: string;
  /** Text für die Ansage bei 10 und 5 Sekunden, z. B. „Noch {n} Sekunden“. */
  announce?: (seconds: number) => string;
}

export function Timer({ timer, serverOffsetMs, label, className, announce }: TimerProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timer.running) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, [timer.running]);

  const ms = remainingOf(timer, serverOffsetMs, now);
  const secs = ms === null ? null : Math.ceil(ms / 1000);
  const urgent = secs !== null && secs <= 10 && timer.running;
  const cue = secs === 10 || secs === 5 ? (announce?.(secs) ?? `${String(secs)} s`) : '';

  return (
    <span className={cx('inline-flex items-baseline', className)}>
      <span
        role="timer"
        aria-label={label}
        aria-live="off"
        className={cx(
          'lx-num font-display font-semibold',
          urgent && 'text-danger',
          !timer.running && 'opacity-70',
        )}
      >
        {ms === null ? '∞' : formatClock(ms)}
      </span>
      <span className="sr-only" aria-live="assertive">
        {timer.running ? cue : ''}
      </span>
    </span>
  );
}
