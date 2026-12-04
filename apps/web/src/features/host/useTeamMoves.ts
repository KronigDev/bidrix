import type { PlayerState } from '@bidrix/game-engine';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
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

  const send = useCallback(
    async (a: { playerId: string; teamId: string | null }): Promise<boolean> => {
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
        return true;
      } catch (e) {
        put(null);
        toast(errorMessage(t, e), 'danger');
        return false;
      }
    },
    [roomId, t],
  );

  /** Mehrere Zuordnungen nacheinander (der Server reiht sie ohnehin je Raum). */
  const sendAll = useCallback(
    async (list: TeamAssignment[]): Promise<boolean> => {
      let ok = true;
      for (const a of list) ok = (await send(a)) && ok;
      return ok;
    },
    [send],
  );

  return { sideOf, move: send, moveAll: sendAll };
}
