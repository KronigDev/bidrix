import type { Handlers } from './registry.ts';
import { freeze, unfreeze } from '../timer.ts';
import { fail } from '../util.ts';
import { finishGame } from './finish.ts';

// TODO(Task 7): `score.adjust {sideId, …}` und `undo` (Seiten statt Spieler) wieder eintragen.
export const controlHandlers: Handlers = {
  'game.pause'(s, _cmd, ctx, out) {
    const timerWasRunning = s.timer?.running === true && s.timer.durationMs !== null;
    if (s.timer) freeze(s.timer, ctx.now);
    s.paused = { resumePhase: s.phase, timerWasRunning };
    s.phase = 'paused';
    out.event('game.paused');
  },

  'game.resume'(s, _cmd, ctx, out) {
    const p = s.paused;
    if (!p) fail('INVALID_TRANSITION');
    s.phase = p.resumePhase;
    if (s.timer && p.timerWasRunning) unfreeze(s.timer, ctx.now);
    s.paused = null;
    out.event('game.resumed');
  },

  'game.end'(s, _cmd, ctx, out) {
    finishGame(s, ctx, out);
  },

  'game.abort'(s, _cmd, _ctx, out) {
    s.phase = 'aborted';
    s.timer = null;
    s.paused = null;
    s.undoStack = [];
    out.event('game.aborted');
  },
};
