import type { PlayerState } from '@bidrix/game-engine';
import { PlayerCard, PlayerMenu, type PlayerActions } from './PlayerCard.tsx';

/** Einzelmodus: jeder Spieler (mit Gerät oder als Gast) ist eine eigene Partei, in Beitrittsreihenfolge. */
export function PlayerList({
  players,
  connected,
  actions,
}: {
  players: PlayerState[];
  connected: string[];
  actions: PlayerActions;
}) {
  const ordered = [...players].sort((a, b) => a.joinOrder - b.joinOrder);
  return (
    <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-1.5">
      {ordered.map((p) => (
        <li key={p.id}>
          <PlayerCard
            player={p}
            online={connected.includes(p.id)}
            menu={<PlayerMenu player={p} teams={null} actions={actions} />}
          />
        </li>
      ))}
    </ol>
  );
}
