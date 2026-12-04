import { startTimer } from './timer.ts';
import { EngineError, type Ctx, type GameState } from './types.ts';
import { round, type Out } from './util.ts';

/** Übergang in die Beweisphase der höchstbietenden Seite; startet den Beweis-Timer (falls `proofSeconds`). */
export function enterProving(s: GameState, sideId: string, target: number, ctx: Ctx, out: Out): void {
  const r = round(s);
  r.proving = { sideId, target, correct: 0, strikes: 0, attempts: [] };
  s.phase = 'proving';
  startTimer(s, 'proof', s.config.proofSeconds, ctx.now);
  out.event('proving.started', { sideId, target });
}

/** Reaktion auf den abgelaufenen Beweis-Timer. TODO(Task 6): gescheitert bzw. Regie entscheidet. */
export function onProofTimerExpired(_s: GameState, _ctx: Ctx, _out: Out): void {
  throw new EngineError('INVALID_TRANSITION', 'Beweiszeit-Ablauf noch nicht implementiert');
}
