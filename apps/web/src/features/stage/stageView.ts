import type { Phase, PublicSide, PublicView } from '@bidrix/game-engine';

/** Szenen der Bühne – eine je Phase; Pause zeigt die unterbrochene Szene mit Pausenschild. */
export type Scene =
  | 'lobby'
  | 'prep'
  | 'intro'
  | 'thinking'
  | 'bidding'
  | 'proving'
  | 'resolution'
  | 'standings'
  | 'finished'
  | 'aborted';

/** Phase ohne Pause (`paused` → die unterbrochene Phase). */
export function phaseOf(view: PublicView): Phase {
  return view.phase === 'paused' ? (view.pausedFrom ?? 'lobby') : view.phase;
}

export function sceneOf(view: PublicView): Scene {
  switch (phaseOf(view)) {
    case 'round_prep':
      return 'prep';
    case 'round_intro':
      return 'intro';
    case 'thinking':
      return 'thinking';
    case 'bidding':
      return 'bidding';
    case 'proving':
      return 'proving';
    case 'round_resolution':
      return 'resolution';
    case 'standings':
      return 'standings';
    case 'finished':
      return 'finished';
    case 'aborted':
      return 'aborted';
    default:
      return 'lobby';
  }
}

export function sideById(view: PublicView, id: string | null | undefined): PublicSide | undefined {
  return id ? view.sides.find((s) => s.id === id) : undefined;
}

export const isSolo = (view: PublicView) => view.config.teamMode === 'solo';

/** Ab so vielen Plätzen wird die Antworttafel dicht: eigene Breite, einzeilige Schilder (Präsentation). */
export const DENSE_FROM = 13;
/** Mehr Schilder passen nicht lesbar (≥ 24 px) auf die Leinwand; darüber nur die aufgedeckten. */
export const SLOT_CAPACITY = 60;

/** Anzahl der Plätze der Tafel: alle Lösungen oder (bei verdeckter Anzahl) die aufgedeckten. */
export const slotTotal = (view: PublicView) => view.slots?.length ?? view.revealed.length;

/** Beweis und Auflösung mit vielen Plätzen: die Tafel bekommt die Breite, die Seitenleiste entfällt. */
export function isDenseBoard(view: PublicView): boolean {
  const scene = sceneOf(view);
  return (scene === 'proving' || scene === 'resolution') && slotTotal(view) >= DENSE_FROM;
}
