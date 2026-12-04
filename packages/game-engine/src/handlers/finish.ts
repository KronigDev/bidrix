import type { Ctx, GameState } from '../types.ts';
import type { Out } from '../util.ts';

/** Punkte einer Runde je Spieler aus den bewerteten Versuchen (ohne manuelle Korrekturen). */
export function roundPoints(s: GameState): Record<string, number> {
  const scores: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const p of s.players) if (!p.removed) scores[p.id] = 0;
  for (const a of s.round?.attempts ?? []) {
    if (a.verdict === 'correct' || a.verdict === 'wrong')
      scores[a.playerId] = (scores[a.playerId] ?? 0) + a.points;
  }
  return { ...scores };
}

export function recordRoundScores(s: GameState): void {
  const r = s.round;
  if (!r || s.roundScores.some((x) => x.roundIndex === r.index)) return;
  s.roundScores.push({ roundIndex: r.index, questionIndex: r.questionIndex, scores: roundPoints(s) });
}

export function finishGame(s: GameState, _ctx: Ctx, out: Out): void {
  if (s.round && s.round.attempts.length > 0) recordRoundScores(s);
  s.phase = 'finished';
  s.timer = null;
  s.paused = null;
  s.undoStack = [];
  out.event('game.finished');
}
