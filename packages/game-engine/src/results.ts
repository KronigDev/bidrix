import type { TeamColor } from '@bidrix/shared';
import { membersOf } from './sides.ts';
import type { GameState } from './types.ts';

export interface ResultRow {
  sideId: string;
  name: string;
  color: TeamColor;
  score: number;
  /** Platz mit geteilten Rängen („1, 1, 3“). */
  rank: number;
  /** Nicht entfernte Mitglieder der Seite (Einzelmodus: der Spieler selbst). */
  memberNames: string[];
}

export interface Results {
  rows: ResultRow[];
  /** Seiten auf Platz 1. */
  winners: string[];
  /** Mehr als ein Sieger (geteilter Sieg). */
  tie: boolean;
}

/** Rangliste aller Seiten: Punkte absteigend, bei Gleichstand Seitenreihenfolge; gleiche Punkte = gleicher Rang. */
export function computeResults(s: GameState): Results {
  const sorted = [...s.sides].sort((a, b) => b.score - a.score || a.position - b.position);
  const rows: ResultRow[] = [];
  sorted.forEach((x, i) => {
    const prev = rows[i - 1];
    rows.push({
      sideId: x.id,
      name: x.name,
      color: x.color,
      score: x.score,
      rank: prev && prev.score === x.score ? prev.rank : i + 1,
      memberNames: membersOf(s, x.id).map((p) => p.name),
    });
  });
  const winners = rows.filter((r) => r.rank === 1).map((r) => r.sideId);
  return { rows, winners, tie: winners.length > 1 };
}
