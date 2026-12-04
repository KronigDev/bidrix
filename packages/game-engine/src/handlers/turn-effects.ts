import { matchAnswer, type MatchResult, type Question } from '@bidrix/shared';
import { startTimer, answerSeconds } from '../timer.ts';
import { nextEligiblePlayer } from '../order.ts';
import type { Attempt, Ctx, GameState, Phase, RoundEndReason } from '../types.ts';
import { eligible, fail, player, round, type Out } from '../util.ts';

export const TURN_PHASES: Phase[] = ['answering', 'answer_submitted', 'answer_review'];

export function currentQuestion(s: GameState): Question {
  const q = s.questions[round(s).questionIndex];
  if (!q) fail('NOT_FOUND', 'Frage fehlt');
  return q;
}

export function pendingAttempt(s: GameState): Attempt | null {
  const last = s.round?.attempts.at(-1);
  return last?.verdict === 'pending' ? last : null;
}

export function dropPendingAttempt(s: GameState): void {
  const r = round(s);
  if (pendingAttempt(s)) r.attempts.pop();
  r.assignedAnswerId = null;
}

/** Spieler `playerId` ist (weiter) am Zug: frischer Antwort-Timer. */
export function giveTurn(s: GameState, playerId: string, ctx: Ctx, out: Out): void {
  const r = round(s);
  if (r.activePlayerId !== playerId) r.wrongThisTurn = 0;
  r.activePlayerId = playerId;
  r.assignedAnswerId = null;
  startTimer(s, 'answer', answerSeconds(s), ctx.now);
  s.phase = 'answering';
  out.event('turn.started', { playerId });
}

export function endRound(s: GameState, reason: RoundEndReason, out: Out): void {
  const r = round(s);
  r.endReason = reason;
  r.activePlayerId = null;
  r.assignedAnswerId = null;
  s.timer = null;
  s.phase = 'round_resolution';
  out.event('round.ended', { reason });
}

/** Prüft die Rundenende-Bedingungen und beendet die Runde gegebenenfalls. */
export function checkRoundEnd(s: GameState, out: Out): boolean {
  // Eine noch unbewertete Antwort hält die Runde offen.
  if (pendingAttempt(s)) return false;
  const r = round(s);
  const q = currentQuestion(s);
  if (r.reveals.length >= q.answers.length) {
    endRound(s, 'all_found', out);
    return true;
  }
  const max = s.config.maxAttemptsPerRound;
  if (max !== null && r.attempts.filter((a) => a.verdict !== 'pending').length >= max) {
    endRound(s, 'attempt_limit', out);
    return true;
  }
  const ps = eligible(s);
  if (ps.length === 0 || ps.every((p) => r.failedSinceCorrect.includes(p.id))) {
    endRound(s, 'all_failed', out);
    return true;
  }
  return false;
}

/** Zug geht an den nächsten berechtigten Spieler. */
export function advanceTurn(s: GameState, ctx: Ctx, out: Out): void {
  const next = nextEligiblePlayer(s, round(s).activePlayerId);
  if (next === null) {
    endRound(s, 'all_failed', out);
    return;
  }
  giveTurn(s, next, ctx, out);
}

/** Der aktive Spieler war erfolglos (falsch, Duplikat, Passen, Zeit). */
export function failAndAdvance(s: GameState, playerId: string, ctx: Ctx, out: Out): void {
  const r = round(s);
  if (!r.failedSinceCorrect.includes(playerId)) r.failedSinceCorrect.push(playerId);
  if (!checkRoundEnd(s, out)) advanceTurn(s, ctx, out);
}

export function recordAttempt(
  s: GameState,
  ctx: Ctx,
  playerId: string,
  text: string,
  source: Attempt['source'],
  noteItemId: string | null,
  verdict: Attempt['verdict'] = 'pending',
): Attempt {
  const a: Attempt = {
    id: ctx.newId(),
    playerId,
    text,
    source,
    noteItemId,
    verdict,
    answerId: null,
    points: 0,
    at: ctx.now,
  };
  if (verdict === 'pending') a.match = matchFor(s, text);
  round(s).attempts.push(a);
  return a;
}

/** Abgleich eines Textes mit den Lösungen der aktuellen Frage (aufgedeckt-Status zum jetzigen Stand). */
export function matchFor(s: GameState, text: string): MatchResult {
  const q = currentQuestion(s);
  const reveals = round(s).reveals;
  return matchAnswer(
    text,
    q.answers.map((a) => ({
      answerId: a.id,
      text: a.text,
      aliases: a.aliases,
      revealed: reveals.some((r) => r.answerId === a.id),
    })),
    { fuzzyThreshold: s.config.fuzzyThreshold },
  );
}

/** Antwortzeit abgelaufen. */
export function handleAnswerTimeout(s: GameState, ctx: Ctx, out: Out): void {
  const r = round(s);
  const pid = r.activePlayerId;
  if (pid === null) return;
  if (s.config.timeoutBehavior === 'manual') {
    if (s.timer) {
      s.timer.running = false;
      s.timer.deadlineAt = null;
      s.timer.remainingMs = 0;
      s.timer.expired = true;
    }
    return;
  }
  recordAttempt(s, ctx, pid, '', 'player', null, 'timeout');
  player(s, pid).stats.timeouts++;
  failAndAdvance(s, pid, ctx, out);
}

/** Wird aufgerufen, wenn ein Spieler entfernt wird oder aussetzt. */
export function afterPlayerLeft(s: GameState, playerId: string, ctx: Ctx, out: Out): void {
  if (!s.round) return;
  const wasPaused = s.phase === 'paused' && s.paused !== null;
  if (wasPaused && s.paused) s.phase = s.paused.resumePhase;

  const r = s.round;
  if (s.phase === 'thinking' && s.config.autoEndThinking) {
    const ps = eligible(s);
    if (ps.length > 0 && ps.every((p) => p.thinkingDone)) {
      s.phase = 'thinking_done';
      s.timer = null;
    }
  } else if (s.phase === 'player_select') {
    if (r.activePlayerId === playerId) r.activePlayerId = nextEligiblePlayer(s, playerId);
    if (eligible(s).length === 0) endRound(s, 'all_failed', out);
  } else if (TURN_PHASES.includes(s.phase)) {
    if (r.activePlayerId === playerId) {
      dropPendingAttempt(s);
      r.failedSinceCorrect = r.failedSinceCorrect.filter((id) => id !== playerId);
      if (!checkRoundEnd(s, out)) advanceTurn(s, ctx, out);
    } else {
      checkRoundEnd(s, out);
    }
  }

  if (wasPaused && s.paused) {
    s.paused.resumePhase = s.phase;
    s.phase = 'paused';
    if (s.timer?.running && s.timer.deadlineAt !== null) {
      s.timer.remainingMs = Math.max(0, s.timer.deadlineAt - ctx.now);
      s.timer.deadlineAt = null;
      s.timer.running = false;
    }
  }
}
