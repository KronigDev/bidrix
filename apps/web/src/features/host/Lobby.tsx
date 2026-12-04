import type { HostView } from '@bidrix/game-engine';
import type { PresencePayload } from '@bidrix/shared';
import { Play, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Button, EmptyState } from '../../ui/index.ts';
import { useConfigSummary } from './ConfigForm.tsx';
import { InvitePanel, type RoomInfo } from './InvitePanel.tsx';
import { PlayerList } from './PlayerList.tsx';
import type { useCommand } from './useCommand.ts';

interface Props {
  room: RoomInfo;
  view: HostView;
  presence: PresencePayload;
  cmd: ReturnType<typeof useCommand>;
}

export function Lobby({ room, view, presence, cmd }: Props) {
  const { t } = useTranslation();
  const summary = useConfigSummary(view.config);
  const players = view.players.filter((p) => !p.removed);
  const enough = players.length >= view.config.minPlayers;
  const run = (c: Command, key?: string) => cmd.run(c, key);
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-10">
      <section
        aria-labelledby="players-h"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="players-h" className="text-lg font-semibold">
            {t('lobby.players')}{' '}
            <span className="lx-num ml-1 text-sm font-normal text-muted">
              {t('lobby.playersCount', { count: players.length, max: view.config.maxPlayers })}
            </span>
          </h2>
          <p className="text-xs text-muted">{t('lobby.reorderHint')}</p>
        </div>
        {players.length === 0 ? (
          <EmptyState
            icon={<Users strokeWidth={1.5} />}
            title={t('lobby.noPlayers')}
            body={t('lobby.noPlayersBody')}
          />
        ) : (
          <PlayerList
            view={view}
            connected={presence.connected}
            onReorder={(order) => void run({ type: 'player.reorder', order }, 'reorder')}
            onRename={(playerId, name) =>
              void run({ type: 'player.rename', playerId, name }, `rename:${playerId}`)
            }
            onRemove={(playerId) => run({ type: 'player.remove', playerId }, `remove:${playerId}`)}
          />
        )}
        <div className="grid gap-2 border-t border-line pt-5">
          <p className="text-sm text-muted">
            <span className="font-medium text-ink">{t('lobby.rules')}:</span> {summary}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              icon={<Play strokeWidth={1.5} />}
              disabled={!enough}
              busy={cmd.isBusy('game.start')}
              onClick={() => void run({ type: 'game.start' })}
              aria-describedby={enough ? undefined : 'start-blocked'}
            >
              {t('lobby.start')}
            </Button>
            {enough ? null : (
              <p id="start-blocked" className="text-sm text-muted">
                {t('lobby.startBlocked', { min: view.config.minPlayers, count: players.length })}
              </p>
            )}
          </div>
        </div>
      </section>
      <aside className="lg:border-l lg:border-line lg:pl-8">
        <InvitePanel room={room} />
      </aside>
    </div>
  );
}
