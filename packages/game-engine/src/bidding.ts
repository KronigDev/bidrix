import { MAX_BID } from './command-schema.ts';
import { enterProving } from './proving.ts';
import { clearTimer, startTimer } from './timer.ts';
import type { Bid, BiddingState, Ctx, GameState } from './types.ts';
import { fail, round, type Out } from './util.ts';

/**
 * Eröffnende Seite der aktuellen Runde (Seiten der Runde in Positionsreihenfolge).
 * `rotate`: Rundenindex mod Anzahl Seiten; `lowest_score`: niedrigster Stand, Gleichstand → niedrigere Position;
 * `random`: über `ctx.random`; `host`: `null` – die Regie muss `bidding.setOpener` senden.
 */
export function chooseOpener(s: GameState, ctx: Ctx): string | null {
  const r = round(s);
  const ids = r.sideIds;
  if (ids.length === 0) return null;
  switch (s.config.openerRule) {
    case 'rotate':
      return ids[r.index % ids.length] ?? null;
    case 'lowest_score': {
      const ranked = ids
        .map((id) => s.sides.find((x) => x.id === id))
        .filter((x) => x !== undefined)
        .sort((a, b) => a.score - b.score || a.position - b.position);
      return ranked[0]?.id ?? null;
    }
    case 'random':
      return ids[Math.min(ids.length - 1, Math.floor(ctx.random() * ids.length))] ?? null;
    case 'host':
      return null;
  }
}

/** Obergrenze eines Gebots: Länge der Lösungsliste bei `answer_count`, sonst `null` (nur Schema-Grenze). */
export function maxBidFor(s: GameState): number | null {
  if (s.config.maxBid !== 'answer_count') return null;
  const q = s.questions[round(s).questionIndex];
  return q ? q.answers.length : null;
}

/** Höchstes mögliche Gebot: Länge der Lösungsliste bzw. die Schema-Grenze `MAX_BID`. */
export function effectiveMaxBid(s: GameState): number {
  return maxBidFor(s) ?? MAX_BID;
}

export function bidding(s: GameState): BiddingState {
  const b = round(s).bidding;
  if (!b) fail('INVALID_TRANSITION', 'Keine Bietphase aktiv');
  return b;
}

/** Nächste nicht gepasste Seite nach der Seite am Zug (Positionsreihenfolge, zyklisch), nie der Höchstbietende. */
export function nextBidder(s: GameState): string | null {
  const ids = round(s).sideIds;
  const b = bidding(s);
  const start = b.turnSideId === null ? -1 : ids.indexOf(b.turnSideId);
  for (let i = 1; i <= ids.length; i++) {
    const id = ids[(start + i + ids.length) % ids.length];
    if (id !== undefined && id !== b.highSideId && !b.passed.includes(id)) return id;
  }
  return null;
}

/** Übergang in die Bietphase (nach `thinking.end`, Ablauf der Überlegungszeit oder `autoEndThinking`). */
export function enterBidding(s: GameState, ctx: Ctx, out: Out): void {
  const r = round(s);
  const opener = chooseOpener(s, ctx);
  r.openerSideId = opener;
  r.bidding = { turnSideId: opener, highBid: null, highSideId: null, passed: [], history: [] };
  s.phase = 'bidding';
  // Ohne Eröffner (Regie wählt) läuft noch keine Bietzeit.
  if (opener === null) clearTimer(s);
  else startTimer(s, 'bid', s.config.bidSeconds, ctx.now);
  out.event('bidding.started', { roundIndex: r.index, openerSideId: opener });
}

/** Legt die eröffnende Seite fest (Regie) und startet ihre Bietzeit. */
export function setOpener(s: GameState, sideId: string, ctx: Ctx, out: Out): void {
  const r = round(s);
  const b = bidding(s);
  if (b.highBid !== null) fail('INVALID_TRANSITION', 'Das Eröffnungsgebot liegt bereits vor');
  r.openerSideId = sideId;
  b.turnSideId = sideId;
  startTimer(s, 'bid', s.config.bidSeconds, ctx.now);
  out.event('bidding.opener', { sideId });
}

type BidSource = Pick<Bid, 'source' | 'playerId'>;

/** Nächster Zug (mit frischer Bietzeit) oder Ende der Bietphase, wenn niemand mehr bieten kann. */
function advance(s: GameState, ctx: Ctx, out: Out): void {
  const b = bidding(s);
  const next = nextBidder(s);
  if (next === null) {
    endBidding(s, ctx, out);
    return;
  }
  b.turnSideId = next;
  startTimer(s, 'bid', s.config.bidSeconds, ctx.now);
}

/** Erfasst ein bereits geprüftes Gebot der Seite am Zug. */
export function recordBid(s: GameState, amount: number, src: BidSource, ctx: Ctx, out: Out): void {
  const b = bidding(s);
  const sideId = b.turnSideId;
  if (sideId === null) fail('NOT_YOUR_TURN');
  b.history.push({ sideId, amount, ...src, at: ctx.now });
  b.highBid = amount;
  b.highSideId = sideId;
  out.event('bid.placed', { sideId, amount });
  if (amount >= effectiveMaxBid(s)) endBidding(s, ctx, out);
  else advance(s, ctx, out);
}

/** Erfasst einen Pass der Seite am Zug (die Eröffnung kann nicht gepasst werden). */
export function recordPass(s: GameState, src: BidSource, ctx: Ctx, out: Out, timeout = false): void {
  const b = bidding(s);
  const sideId = b.turnSideId;
  if (sideId === null) fail('NOT_YOUR_TURN');
  if (b.highBid === null) fail('MUST_OPEN', 'Die eröffnende Seite muss bieten');
  b.passed.push(sideId);
  b.history.push({
    sideId,
    amount: null,
    ...src,
    at: ctx.now,
    ...(timeout ? { timeout: true as const } : {}),
  });
  out.event('bid.passed', timeout ? { sideId, amount: null, timeout } : { sideId, amount: null });
  advance(s, ctx, out);
}

/** Beendet das Bieten mit dem aktuellen Höchstgebot und eröffnet die Beweisphase. */
export function endBidding(s: GameState, ctx: Ctx, out: Out): void {
  const b = bidding(s);
  if (b.highSideId === null || b.highBid === null) fail('INVALID_TRANSITION', 'Kein Höchstgebot');
  b.turnSideId = null;
  clearTimer(s);
  enterProving(s, b.highSideId, b.highBid, ctx, out);
}

/**
 * Reaktion auf den abgelaufenen Bietzeit-Timer (der Timer ist bereits als abgelaufen markiert).
 * Eröffnungsgebot oder `bidTimeoutBehavior: 'manual'`: die Regie entscheidet. Sonst passt die Seite am Zug.
 */
export function onBidTimerExpired(s: GameState, ctx: Ctx, out: Out): void {
  const b = bidding(s);
  if (b.turnSideId === null || b.highBid === null || s.config.bidTimeoutBehavior !== 'pass') return;
  recordPass(s, { source: 'host', playerId: null }, ctx, out, true);
}
