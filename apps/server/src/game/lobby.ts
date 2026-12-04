import type { GameState, PlayerState, SideState } from '@bidrix/game-engine';
import type { TeamColor } from '@bidrix/shared';

/** Team aus `room_teams`. */
export interface LobbyTeam {
  id: string;
  name: string;
  color: TeamColor;
  position: number;
}

/** Teilnehmer aus `room_participants` (nicht ausgeschieden), in Beitrittsreihenfolge. */
export interface LobbyParticipant {
  id: string;
  name: string;
  avatarSeed: string;
  hostManaged: boolean;
  teamId: string | null;
}

/**
 * Baut den Lobby-Zustand eines frisch erzeugten Spiels aus der Datenbank (Quelle der Wahrheit für Teams und
 * Teilnehmer): Teams werden im Teammodus zu Seiten, Spieler behalten ihre Teamzuordnung. Im Einzelmodus gibt es
 * keine Seiten vor `game.start`. `ready` wird aus einem früheren Lobby-Zustand übernommen, falls vorhanden.
 */
export function rebuildLobby(
  fresh: GameState,
  lobby: { teams: readonly LobbyTeam[]; participants: readonly LobbyParticipant[] },
  previous: readonly PlayerState[] = [],
): GameState {
  const teamsMode = fresh.config.teamMode === 'teams';
  const sides: SideState[] = teamsMode
    ? [...lobby.teams]
        .sort((a, b) => a.position - b.position)
        .map((t, i) => ({
          id: t.id,
          name: t.name,
          color: t.color,
          position: i,
          score: 0,
          thinkingDone: false,
        }))
    : [];
  const ids = new Set(sides.map((x) => x.id));
  const ready = new Map(previous.map((p) => [p.id, p.ready]));
  const players: PlayerState[] = lobby.participants.map((p, i) => ({
    id: p.id,
    name: p.name,
    avatarSeed: p.avatarSeed,
    joinOrder: i,
    sideId: teamsMode && p.teamId !== null && ids.has(p.teamId) ? p.teamId : null,
    ready: ready.get(p.id) ?? false,
    thinkingDone: false,
    removed: false,
    hostManaged: p.hostManaged,
  }));
  return { ...fresh, sides, players };
}
