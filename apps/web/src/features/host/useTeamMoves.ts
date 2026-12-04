import type { PlayerState } from '@bidrix/game-engine';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { toast } from '../../ui/index.ts';
import type { TeamAssignment } from './autoFill.ts';
import { lobbyApi } from './lobbyApi.ts';

interface Pending {
  teamId: string | null;
  /** Version, ab der der Spielzustand die Zuordnung enthält (Antwort des Servers); `null` = Anfrage läuft. */
  until: number | null;
}

/**
 * Teamzuordnungen über HTTP mit sofortiger Anzeige: Bis der neue Zustand über den Socket ankommt (Version aus der
 * Antwort), steht der Spieler schon im Zielteam. Ein Fehler setzt ihn zurück und meldet sich lokalisiert.
 */
export function useTeamMoves(roomId: string, version: number) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(() => new Map());

  const sideOf = useCallback(
    (p: PlayerState): string | null => {
      const m = pending.get(p.id);
      return m && (m.until === null || version < m.until) ? m.teamId : p.sideId;
    },
    [pending, version],
  );

  /** Sendet eine Zuordnung; liefert `null` bei Erfolg, sonst den Fehler (ohne Meldung, wenn `quiet`). */
  const send = useCallback(
    async (a: { playerId: string; teamId: string | null }, quiet = false): Promise<unknown> => {
      const put = (v: Pending | null) => {
        setPending((cur) => {
          const next = new Map(cur);
          if (v) next.set(a.playerId, v);
          else next.delete(a.playerId);
          return next;
        });
      };
      put({ teamId: a.teamId, until: null });
      try {
        const r = await lobbyApi.assignTeam(roomId, a.playerId, a.teamId);
        put({ teamId: a.teamId, until: r.version });
        return null;
      } catch (e) {
        put(null);
        if (!quiet) toast(errorMessage(t, e), 'danger');
        return e;
      }
    },
    [roomId, t],
  );

  /**
   * Mehrere Zuordnungen nacheinander (der Server reiht sie ohnehin je Raum). Fehler werden gesammelt statt einzeln
   * gemeldet; nach `TEAM_LIMIT` bricht die Reihe ab, weil die übrige Verteilung darauf aufbaute.
   */
  const sendAll = useCallback(
    async (list: TeamAssignment[]): Promise<{ done: number; total: number; error: unknown }> => {
      let done = 0;
      let error: unknown = null;
      for (const a of list) {
        const e = await send(a, true);
        if (e === null) {
          done++;
          continue;
        }
        error = e;
        if (e instanceof ApiError && e.code === 'TEAM_LIMIT') break;
      }
      return { done, total: list.length, error };
    },
    [send],
  );

  return { sideOf, move: send, moveAll: sendAll };
}
