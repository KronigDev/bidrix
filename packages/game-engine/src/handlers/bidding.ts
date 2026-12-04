import type { Handlers } from './registry.ts';
import { bidding, endBidding, maxBidFor, recordBid, recordPass, setOpener } from '../bidding.ts';
import { sideOfPlayer } from '../sides.ts';
import type { Bid, Ctx, GameState } from '../types.ts';
import { fail, player, round, type Out } from '../util.ts';

/** Prüft, dass die Seite an dieser Runde teilnimmt. */
function roundSide(s: GameState, sideId: string): string {
  if (!round(s).sideIds.includes(sideId)) fail('NOT_ON_SIDE', `Seite ${sideId} spielt in dieser Runde nicht`);
  return sideId;
}

/**
 * Bestimmt, für wen ein Gebot/Pass gilt, und prüft das Zugrecht.
 * Spieler: Seite aus dem Akteur, `sideId` im Kommando ist verboten. Regie: `sideId` ist Pflicht (stellvertretend).
 */
function turnActor(s: GameState, sideId: string | undefined, ctx: Ctx): Pick<Bid, 'source' | 'playerId'> {
  const b = bidding(s);
  let side: string;
  let src: Pick<Bid, 'source' | 'playerId'>;
  if (ctx.actor.role === 'player') {
    if (sideId !== undefined) fail('INVALID_PAYLOAD', 'Spieler bieten nur für ihre eigene Seite');
    const p = player(s, ctx.actor.playerId);
    const own = sideOfPlayer(s, p.id);
    if (own === null || !round(s).sideIds.includes(own))
      fail('NOT_ON_SIDE', 'Spieler gehört zu keiner Seite');
    side = own;
    src = { source: 'player', playerId: p.id };
  } else {
    if (sideId === undefined) fail('INVALID_PAYLOAD', 'Die Regie muss die Seite angeben');
    side = roundSide(s, sideId);
    src = { source: 'host', playerId: null };
  }
  if (b.turnSideId !== side) fail('NOT_YOUR_TURN');
  return src;
}

function checkAmount(s: GameState, amount: number): void {
  const b = bidding(s);
  if (amount < s.config.minBid) fail('BID_TOO_LOW', `Mindestgebot ist ${String(s.config.minBid)}`);
  if (b.highBid !== null) {
    if (amount <= b.highBid) fail('BID_TOO_LOW', 'Das Gebot muss das Höchstgebot übertreffen');
    if (amount - b.highBid < s.config.bidIncrement)
      fail('BID_STEP', `Mindestschritt ist ${String(s.config.bidIncrement)}`);
  }
  checkMax(s, amount);
}

function checkMax(s: GameState, amount: number): void {
  const max = maxBidFor(s);
  if (max !== null && amount > max) fail('BID_TOO_HIGH', `Höchstgebot ist ${String(max)}`);
}

export const biddingHandlers: Handlers = {
  'bidding.setOpener'(s, cmd, ctx, out) {
    setOpener(s, roundSide(s, cmd.sideId), ctx, out);
  },

  'bid.place'(s, cmd, ctx, out) {
    const src = turnActor(s, cmd.sideId, ctx);
    checkAmount(s, cmd.amount);
    recordBid(s, cmd.amount, src, ctx, out);
  },

  'bid.pass'(s, cmd, ctx, out) {
    recordPass(s, turnActor(s, cmd.sideId, ctx), ctx, out);
  },

  'bid.award'(s, cmd, ctx, out) {
    const b = bidding(s);
    const sideId = roundSide(s, cmd.sideId);
    // Regie-Übersteuerung: jedes Gebot von 1 bis zum Höchstgebot, ohne `minBid`/`bidIncrement`.
    checkMax(s, cmd.amount);
    b.history.push({ sideId, amount: cmd.amount, source: 'host', playerId: null, at: ctx.now, award: true });
    b.highBid = cmd.amount;
    b.highSideId = sideId;
    out.event('bid.awarded', { sideId, amount: cmd.amount });
    endBidding(s, ctx, out);
  },

  'bidding.close'(s, _cmd, ctx, out: Out) {
    const b = bidding(s);
    if (b.highBid === null || b.highSideId === null) fail('INVALID_TRANSITION', 'Noch kein Gebot abgegeben');
    out.event('bidding.closed', { sideId: b.highSideId, amount: b.highBid });
    endBidding(s, ctx, out);
  },
};
