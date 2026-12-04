import type { PlayerState, SideState } from '@bidrix/game-engine';

/** Wie `MAX_TEAM_MEMBERS` in der Engine: ein Team hat höchstens acht Mitglieder. */
export const TEAM_MEMBER_LIMIT = 8;

export interface TeamAssignment {
  playerId: string;
  teamId: string;
}

/**
 * „Teams automatisch auffüllen“: verteilt Spieler mit Gerät, die noch kein Team haben, in Beitrittsreihenfolge
 * jeweils auf das Team mit den wenigsten Mitgliedern (bei Gleichstand das vordere). Gastspieler bleiben, wo sie
 * sind – die Regie ordnet sie bewusst zu. Volle Teams werden übersprungen. Reine Funktion; der Server prüft jede
 * Zuordnung ohnehin selbst.
 */
export function autoFillTeams(
  players: readonly PlayerState[],
  sides: readonly SideState[],
): TeamAssignment[] {
  const active = players.filter((p) => !p.removed);
  const counts = new Map(sides.map((s) => [s.id, active.filter((p) => p.sideId === s.id).length]));
  const order = [...sides].sort((a, b) => a.position - b.position);
  const waiting = active
    .filter((p) => !p.hostManaged && (p.sideId === null || !counts.has(p.sideId)))
    .sort((a, b) => a.joinOrder - b.joinOrder);
  const out: TeamAssignment[] = [];
  for (const p of waiting) {
    let best: SideState | null = null;
    for (const s of order) {
      const n = counts.get(s.id) ?? 0;
      if (n >= TEAM_MEMBER_LIMIT) continue;
      if (best === null || n < (counts.get(best.id) ?? 0)) best = s;
    }
    if (!best) break;
    counts.set(best.id, (counts.get(best.id) ?? 0) + 1);
    out.push({ playerId: p.id, teamId: best.id });
  }
  return out;
}
