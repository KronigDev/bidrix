import { startTimer } from './timer.ts';
import { EngineError, type Ctx, type GameState } from './types.ts';
import { round, type Out } from './util.ts';

/**
 * Übergang in die Bietphase (nach `thinking.end`, Ablauf der Überlegungszeit oder `autoEndThinking`).
 *
 * TODO(Task 5): Eröffner bestimmen (`chooseOpener`), `openerSideId`/`turnSideId` setzen und den Bietzeit-Timer an
 *   den Zug binden. Bis dahin: leerer Bietzustand, Bietzeit-Timer (falls `bidSeconds`) für den Eröffnungszug.
 */
export function enterBidding(s: GameState, ctx: Ctx, out: Out): void {
  const r = round(s);
  r.bidding = { turnSideId: null, highBid: null, highSideId: null, passed: [], history: [] };
  s.phase = 'bidding';
  startTimer(s, 'bid', s.config.bidSeconds, ctx.now);
  out.event('bidding.started', { roundIndex: r.index });
}

/** Reaktion auf den abgelaufenen Bietzeit-Timer. TODO(Task 5): Pass bzw. Regie entscheidet (`bidTimeoutBehavior`). */
export function onBidTimerExpired(_s: GameState, _ctx: Ctx, _out: Out): void {
  throw new EngineError('INVALID_TRANSITION', 'Bietzeit-Ablauf noch nicht implementiert');
}
