import type { GameState, Outcome } from './types.ts';
import { round } from './util.ts';

/**
 * Punkte je Seite für den Ausgang einer Runde (nur Seiten mit Buchung ≠ 0).
 * Erfolg: Gebot (`bid`) bzw. Gebot plus Zusatzlösungen (`bid_plus_extra`).
 * Misserfolg: `auto` = Teammodus `opponents_full`, Einzelmodus `opponents_half`; Gegner = Seiten der Runde ohne Bieter.
 */
export function computeAwards(s: GameState, outcome: Omit<Outcome, 'awards'>): Record<string, number> {
  const { sideId, bid, correct } = outcome;
  const awards: Record<string, number> = {};
  const book = (id: string, points: number): void => {
    if (points !== 0) awards[id] = points;
  };
  if (outcome.result === 'success') {
    book(sideId, s.config.successPoints === 'bid_plus_extra' ? bid + Math.max(0, correct - bid) : bid);
    return awards;
  }
  const opponents = round(s).sideIds.filter((id) => id !== sideId);
  let rule = s.config.failurePoints;
  if (rule === 'auto') rule = s.config.teamMode === 'teams' ? 'opponents_full' : 'opponents_half';
  switch (rule) {
    case 'opponents_full':
      for (const id of opponents) book(id, bid);
      break;
    case 'opponents_half':
      for (const id of opponents) book(id, Math.floor(bid / 2));
      break;
    case 'bidder_minus':
      book(sideId, -bid);
      break;
    case 'none':
      break;
  }
  return awards;
}
