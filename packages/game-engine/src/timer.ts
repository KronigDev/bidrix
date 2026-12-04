import type { GameState, TimerState } from './types.ts';

/** Toleranz für Timer-Callbacks, die minimal vor der Deadline feuern. */
export const EXPIRE_TOLERANCE_MS = 50;

/**
 * Startet einen Timer mit absoluter Deadline (Überlegungs-, Bietzeit- oder Beweistimer).
 * `seconds === null` bedeutet „unbegrenzt“: dann gibt es keinen Timer (`s.timer = null`).
 */
export function startTimer(
  s: GameState,
  kind: TimerState['kind'],
  seconds: number | null,
  now: number,
): void {
  if (seconds === null) {
    s.timer = null;
    return;
  }
  const durationMs = seconds * 1000;
  s.timer = {
    kind,
    durationMs,
    deadlineAt: now + durationMs,
    remainingMs: null,
    running: true,
    expired: false,
  };
}

export function clearTimer(s: GameState): void {
  s.timer = null;
}

export function remainingMs(t: TimerState, now: number): number | null {
  if (t.durationMs === null) return null;
  if (t.running && t.deadlineAt !== null) return Math.max(0, t.deadlineAt - now);
  return t.remainingMs;
}

/** Hält einen laufenden Timer an; die Restzeit wird eingefroren. */
export function freeze(t: TimerState, now: number): void {
  if (!t.running || t.durationMs === null) return;
  t.remainingMs = remainingMs(t, now);
  t.deadlineAt = null;
  t.running = false;
}

/** Setzt einen angehaltenen Timer fort: Deadline = jetzt + Restzeit. */
export function unfreeze(t: TimerState, now: number): void {
  if (t.running || t.durationMs === null || t.expired) return;
  t.deadlineAt = now + (t.remainingMs ?? 0);
  t.remainingMs = null;
  t.running = true;
}

/** Überlegungszeit der aktuellen Runde: Fragenwert (falls gesetzt) vor Spielkonfiguration. */
export function thinkingSeconds(s: GameState): number | null {
  const q = s.round ? s.questions[s.round.questionIndex] : undefined;
  return q?.thinkingSeconds !== undefined ? q.thinkingSeconds : s.config.thinkingSeconds;
}
