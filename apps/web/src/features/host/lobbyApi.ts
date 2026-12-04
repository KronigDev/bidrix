import type { GameConfig, TeamColor } from '@bidrix/shared';
import { api } from '../../lib/api.ts';

/**
 * HTTP-Routen der Regie für Teams, Gastspieler und Lobby-Regeln. Der Server ändert Datenbank und Spielzustand
 * gemeinsam und sendet den neuen Zustand über den Socket – die Ansicht folgt von dort, nicht aus den Antworten.
 */

interface Versioned {
  version: number;
}

const room = (roomId: string) => `/api/rooms/${roomId}`;

export const lobbyApi = {
  createTeam: (roomId: string, team: { name: string; color: TeamColor }) =>
    api.post<Versioned & { team: { id: string } }>(`${room(roomId)}/teams`, team),

  updateTeam: (roomId: string, teamId: string, patch: { name?: string; color?: TeamColor }) =>
    api.patch<Versioned>(`${room(roomId)}/teams/${teamId}`, patch),

  deleteTeam: (roomId: string, teamId: string) => api.del<Versioned>(`${room(roomId)}/teams/${teamId}`),

  /** Gastspieler ohne Gerät (`host_managed`). */
  addGuest: (roomId: string, name: string) =>
    api.post<Versioned & { participant: { id: string; name: string } }>(`${room(roomId)}/participants`, {
      name,
    }),

  /** Teamzuordnung; `null` löst sie. */
  assignTeam: (roomId: string, participantId: string, teamId: string | null) =>
    api.patch<Versioned>(`${room(roomId)}/participants/${participantId}`, { teamId }),

  /** Regeln der Lobby; ein Wechsel der Spielweise baut die Seiten serverseitig neu auf. */
  updateConfig: (roomId: string, config: GameConfig) => api.patch<{ ok: true }>(room(roomId), { config }),
};
