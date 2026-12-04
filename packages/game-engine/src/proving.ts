import { EngineError, type Ctx, type GameState } from './types.ts';
import type { Out } from './util.ts';

/** Reaktion auf den abgelaufenen Beweis-Timer. TODO(Task 6): gescheitert bzw. Regie entscheidet. */
export function onProofTimerExpired(_s: GameState, _ctx: Ctx, _out: Out): void {
  throw new EngineError('INVALID_TRANSITION', 'Beweiszeit-Ablauf noch nicht implementiert');
}
