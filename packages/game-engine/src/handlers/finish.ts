import { computeResults } from '../results.ts';
import type { Ctx, GameState } from '../types.ts';
import type { Out } from '../util.ts';

/**
 * Beendet das Spiel: Phase `finished`, Timer, Pause und Undo-Stapel werden geleert. Eine offene Runde wird nicht
 * gewertet; die Ergebnisse liefert `computeResults` jederzeit aus dem Zustand.
 */
export function finishGame(s: GameState, _ctx: Ctx, out: Out): void {
  s.phase = 'finished';
  s.timer = null;
  s.paused = null;
  s.undoStack = [];
  const { winners, tie } = computeResults(s);
  out.event('game.finished', { winners, tie });
}

/** Hält den Punktestand aller Seiten nach der aktuellen Runde fest (ersetzt einen früheren Eintrag der Runde). */
export function recordRoundScores(s: GameState): void {
  const r = s.round;
  if (!r) return;
  s.roundScores = s.roundScores.filter((x) => x.roundIndex !== r.index);
  s.roundScores.push({
    roundIndex: r.index,
    questionIndex: r.questionIndex,
    scores: Object.fromEntries(s.sides.map((x) => [x.id, x.score])),
  });
}
