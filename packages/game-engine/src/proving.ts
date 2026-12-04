import { matchAnswer, type MatchResult } from '@bidrix/shared';
import { computeAwards } from './scoring.ts';
import { clearTimer, startTimer } from './timer.ts';
import type { Ctx, GameState, Outcome, ProofAttempt, ProvingState } from './types.ts';
import { addScore, fail, round, type Out } from './util.ts';

/** Höchstzahl offener (ungewerteter) Spielereinreichungen je Beweis. */
export const MAX_PENDING_ATTEMPTS = 20;
export const PROOF_TEXT_MAX = 200;

/** Übergang in die Beweisphase der höchstbietenden Seite; startet den Beweis-Timer (falls `proofSeconds`). */
export function enterProving(s: GameState, sideId: string, target: number, ctx: Ctx, out: Out): void {
  const r = round(s);
  r.proving = { sideId, target, correct: 0, strikes: 0, attempts: [], lastJudgedAttemptId: null };
  s.phase = 'proving';
  startTimer(s, 'proof', s.config.proofSeconds, ctx.now);
  out.event('proving.started', { sideId, target });
}

export function provingState(s: GameState): ProvingState {
  const p = round(s).proving;
  if (!p) fail('INVALID_TRANSITION', 'Keine Beweisphase aktiv');
  return p;
}

function currentAnswers(s: GameState) {
  const q = s.questions[round(s).questionIndex];
  if (!q) fail('NOT_FOUND', 'Frage nicht gefunden');
  return q.answers;
}

function isRevealed(s: GameState, answerId: string): boolean {
  return round(s).reveals.some((x) => x.answerId === answerId);
}

/** Abgleich mit der Lösungsliste – nur Hinweis für die Regie, gewertet wird nie automatisch. */
export function matchFor(s: GameState, text: string): MatchResult {
  const candidates = currentAnswers(s).map((a) => ({
    answerId: a.id,
    text: a.text,
    aliases: a.aliases,
    revealed: isRevealed(s, a.id),
  }));
  return matchAnswer(text, candidates, { fuzzyThreshold: s.config.fuzzyThreshold });
}

export function cleanProofText(text: string): string {
  const t = text.trim();
  if (t.length < 1 || t.length > PROOF_TEXT_MAX)
    fail('INVALID_PAYLOAD', `Antwort muss 1–${String(PROOF_TEXT_MAX)} Zeichen lang sein`);
  return t;
}

/** Legt einen offenen Versuch der Beweisseite an. */
export function addAttempt(
  s: GameState,
  text: string,
  src: Pick<ProofAttempt, 'source' | 'playerId' | 'noteItemId'>,
  ctx: Ctx,
): ProofAttempt {
  const p = provingState(s);
  const clean = cleanProofText(text);
  const attempt: ProofAttempt = {
    id: ctx.newId(),
    sideId: p.sideId,
    text: clean,
    ...src,
    verdict: 'pending',
    answerId: null,
    at: ctx.now,
    match: matchFor(s, clean),
  };
  p.attempts.push(attempt);
  return attempt;
}

export function pendingCount(p: ProvingState): number {
  return p.attempts.filter((a) => a.verdict === 'pending').length;
}

/** Ändert die Kreuze (unter 0 → `INVALID_TRANSITION`); erreicht die Seite `maxStrikes`, ist der Beweis gescheitert. */
export function changeStrikes(s: GameState, delta: number, ctx: Ctx, out: Out): void {
  const p = provingState(s);
  if (p.strikes + delta < 0) fail('INVALID_TRANSITION', 'Keine Kreuze zum Entfernen');
  p.strikes += delta;
  out.event('proof.strike', { sideId: p.sideId, delta, strikes: p.strikes });
  if (p.strikes >= s.config.maxStrikes) endProof(s, 'failure', 'strikes', ctx, out);
}

/** Wertet einen offenen Versuch. Richtig deckt die Lösung auf; falsch (und Duplikat bei `duplicateIsStrike`) kostet ein Kreuz. */
export function judgeAttempt(
  s: GameState,
  attempt: ProofAttempt,
  verdict: 'correct' | 'wrong' | 'duplicate',
  answerId: string | undefined,
  ctx: Ctx,
  out: Out,
): void {
  const p = provingState(s);
  if (attempt.verdict !== 'pending') fail('INVALID_TRANSITION', 'Versuch ist bereits gewertet');
  let answerText: string | null = null;
  if (verdict !== 'wrong') {
    if (answerId === undefined) fail('INVALID_PAYLOAD', 'Lösung fehlt');
    const answer = currentAnswers(s).find((a) => a.id === answerId);
    if (!answer) fail('NOT_FOUND', 'Lösung nicht gefunden');
    const revealed = isRevealed(s, answerId);
    if (verdict === 'correct' && revealed) fail('ALREADY_REVEALED');
    if (verdict === 'duplicate' && !revealed) fail('NOT_REVEALED');
    attempt.answerId = answerId;
    answerText = answer.text;
  }
  attempt.verdict = verdict;
  p.lastJudgedAttemptId = attempt.id;

  // Regie: immer mit Text. Öffentlich: richtige Begriffe nur als aufgedeckte Lösung (der Text könnte ein Alias sein
  // oder weitere verdeckte Lösungen nennen), falsche/doppelte Texte nur mit `showWrongAnswersPublicly`.
  const data = { attemptId: attempt.id, sideId: p.sideId, verdict };
  const answer = verdict === 'correct' ? { answerId, answerText } : {};
  out.event('proof.judged', { ...data, text: attempt.text, ...answer }, 'host');
  const showText = verdict !== 'correct' && s.config.showWrongAnswersPublicly;
  out.event('proof.judged', { ...data, ...(showText ? { text: attempt.text } : {}), ...answer });

  if (verdict === 'correct' && attempt.answerId !== null) {
    round(s).reveals.push({ answerId: attempt.answerId, bySideId: p.sideId, at: ctx.now });
    p.correct++;
    if (s.config.endProofAtTarget && p.correct >= p.target) endProof(s, 'success', 'target', ctx, out);
  } else if (verdict === 'wrong' || s.config.duplicateIsStrike) {
    changeStrikes(s, 1, ctx, out);
  }
}

/**
 * Beendet den Beweis: Ausgang festhalten, Punkte buchen, Timer löschen, Phase `round_resolution`.
 * Offene Versuche bleiben als `pending` im Protokoll.
 */
export function endProof(
  s: GameState,
  result: Outcome['result'],
  reason: Outcome['reason'],
  _ctx: Ctx,
  out: Out,
): void {
  const r = round(s);
  const p = provingState(s);
  const base = { result, sideId: p.sideId, bid: p.target, correct: p.correct, strikes: p.strikes, reason };
  const awards = computeAwards(s, base);
  const outcome: Outcome = { ...base, awards };
  r.outcome = outcome;
  const scoreReason = result === 'success' ? 'bid_success' : 'bid_failure';
  for (const [sideId, delta] of Object.entries(awards)) addScore(s, out, sideId, delta, scoreReason);
  clearTimer(s);
  s.phase = 'round_resolution';
  out.event('round.outcome', { outcome });
}

/**
 * Reaktion auf den abgelaufenen Beweis-Timer (der Timer ist bereits als abgelaufen markiert).
 * `fail`: der Beweis ist gescheitert; `manual`: die Regie entscheidet.
 */
export function onProofTimerExpired(s: GameState, ctx: Ctx, out: Out): void {
  if (s.config.proofTimeoutBehavior === 'fail') endProof(s, 'failure', 'timeout', ctx, out);
}
