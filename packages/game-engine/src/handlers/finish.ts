import type { Ctx, GameState } from '../types.ts';
import type { Out } from '../util.ts';

/**
 * Beendet das Spiel. TODO(Task 7): Rundenstände festhalten und Ergebnisse berechnen; bis dahin nur der
 * Phasenwechsel samt Aufräumen von Timer, Pause und Undo-Stapel.
 */
export function finishGame(s: GameState, _ctx: Ctx, out: Out): void {
  s.phase = 'finished';
  s.timer = null;
  s.paused = null;
  s.undoStack = [];
  out.event('game.finished');
}
