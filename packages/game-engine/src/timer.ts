import type { GameState, TimerState } from './types.ts';

/** Toleranz für Timer-Callbacks, die minimal vor der Deadline feuern. */
export const EXPIRE_TOLERANCE_MS = 50;

export function startTimer(
  s: GameState,
  kind: TimerState['kind'],
  seconds: number | null,
  now: number,
): void {
  const durationMs = seconds === null ? null : seconds * 1000;
  s.timer = {
    kind,
    durationMs,
    deadlineAt: durationMs === null ? null : now + durationMs,
    remainingMs: null,
    running: true,
    expired: false,
  };
}

export function remainingMs(t: TimerState, now: number): number | null {
  if (t.durationMs === null) return null;
  if (t.running && t.deadlineAt !== null) return Math.max(0, t.deadlineAt - now);
  return t.remainingMs;
}

export function freeze(t: TimerState, now: number): void {
  if (!t.running || t.durationMs === null) return;
  t.remainingMs = remainingMs(t, now);
  t.deadlineAt = null;
  t.running = false;
}

export function unfreeze(t: TimerState, now: number): void {
  if (t.running || t.durationMs === null || t.expired) return;
  t.deadlineAt = now + (t.remainingMs ?? 0);
  t.remainingMs = null;
  t.running = true;
}

export function thinkingSeconds(s: GameState): number | null {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  return q?.thinkingSeconds !== undefined ? q.thinkingSeconds : s.config.thinkingSeconds;
}

export function answerSeconds(s: GameState): number | null {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  return q?.answerSeconds !== undefined ? q.answerSeconds : s.config.answerSeconds;
}
