import type { GameState, PlayerState, SideState } from './types.ts';

/** Seiten im Spiel in Positionsreihenfolge; während einer Stechrunde nur deren Seiten. */
export function activeSides(s: GameState): SideState[] {
  const tb = s.tiebreakSideIds;
  return s.sides.filter((x) => tb === null || tb.includes(x.id)).sort((a, b) => a.position - b.position);
}

/** Nicht entfernte Spieler einer Seite (Beitrittsreihenfolge). */
export function membersOf(s: GameState, sideId: string): PlayerState[] {
  return s.players.filter((p) => !p.removed && p.sideId === sideId);
}

/** Seite eines (nicht entfernten) Spielers oder `null`. */
export function sideOfPlayer(s: GameState, playerId: string): string | null {
  return s.players.find((p) => p.id === playerId && !p.removed)?.sideId ?? null;
}

/** Alle aktiven Seiten außer `sideId`. */
export function opponentsOf(s: GameState, sideId: string): SideState[] {
  return activeSides(s).filter((x) => x.id !== sideId);
}
