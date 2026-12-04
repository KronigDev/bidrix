import type { HostView } from '@bidrix/game-engine';
import type { PresencePayload } from '@bidrix/shared';
import { Info, Play, TriangleAlert, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState } from '../../ui/index.ts';
import { useConfigSummary } from './ConfigForm.tsx';
import { GuestForm } from './GuestForm.tsx';
import { InvitePanel, type RoomInfo } from './InvitePanel.tsx';
import type { PlayerActions } from './PlayerCard.tsx';
import { PlayerList } from './PlayerList.tsx';
import { RulesDialog } from './RulesDialog.tsx';
import { TeamBoard } from './TeamBoard.tsx';
import type { useCommand } from '../../lib/useCommand.ts';

interface Props {
  room: RoomInfo;
  view: HostView;
  presence: PresencePayload;
  cmd: ReturnType<typeof useCommand>;
}

/**
 * Startbedingung wie in der Engine (`game.start`): Teams brauchen mindestens zwei Teams – leere Teams zählen, sie
 * spielen mündlich über die Regie; Einzeln braucht mindestens zwei Spieler (mit Gerät oder als Gast).
 */
export function startState(view: HostView) {
  const players = view.players.filter((p) => !p.removed);
  if (view.config.teamMode === 'solo') {
    return {
      ok: players.length >= 2,
      reason: 'players' as const,
      count: players.length,
      empty: 0,
      waiting: 0,
    };
  }
  const ids = new Set(view.sides.map((s) => s.id));
  const empty = view.sides.filter((s) => !players.some((p) => p.sideId === s.id)).length;
  const waiting = players.filter((p) => p.sideId === null || !ids.has(p.sideId)).length;
  return { ok: view.sides.length >= 2, reason: 'teams' as const, count: view.sides.length, empty, waiting };
}

export function Lobby({ room, view, presence, cmd }: Props) {
  const { t } = useTranslation();
  const summary = useConfigSummary(view.config);
  const players = view.players.filter((p) => !p.removed);
  const teams = view.config.teamMode === 'teams';
  const start = startState(view);
  const actions: PlayerActions = {
    onRename: (playerId, name) => {
      void cmd.run({ type: 'player.rename', playerId, name }, `rename:${playerId}`);
    },
    onRemove: (playerId) => cmd.run({ type: 'player.remove', playerId }, `remove:${playerId}`),
  };

  return (
    // Reihenfolge im DOM: Einladen → Tafel → Verwaltung. Klein untereinander (Code zuerst, um ihn zu teilen), ab lg
    // rechts in einer Spalte neben der Tafel.
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-x-10 lg:gap-y-0">
      <div className="lg:col-start-2 lg:row-start-1 lg:border-l lg:border-line lg:pl-8">
        <InvitePanel room={room} part="invite" />
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <p className="min-w-0">
            <span className="font-medium">{t('lobby.rules')}</span>
            <span className="ml-3 text-muted">{summary}</span>
          </p>
          <RulesDialog roomId={room.id} config={view.config} />
        </div>

        <section aria-labelledby="players-h" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="players-h" className="font-display text-xl font-bold tracking-tight">
              {teams ? t('lobby.teams') : t('lobby.players')}
            </h2>
            <p className="lx-num text-sm text-muted">
              {teams ? `${t('lobby.teamsCount', { count: view.sides.length })} · ` : ''}
              {t('lobby.playersCount', { count: players.length, max: view.config.maxPlayers })}
            </p>
          </div>
          {teams ? (
            <TeamBoard
              roomId={room.id}
              version={view.version}
              teams={view.sides}
              players={players}
              connected={presence.connected}
              actions={actions}
            />
          ) : players.length === 0 ? (
            <EmptyState
              icon={<Users strokeWidth={1.5} />}
              title={t('lobby.noPlayers')}
              body={t('lobby.noPlayersBody')}
            />
          ) : (
            <PlayerList players={players} connected={presence.connected} actions={actions} />
          )}
        </section>

        <section className="rounded-lg bg-surface-2/60 p-4">
          <GuestForm
            roomId={room.id}
            teams={teams ? [...view.sides].sort((a, b) => a.position - b.position) : null}
          />
        </section>

        <div className="grid gap-3 border-t border-line pt-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button
              variant="primary"
              size="lg"
              icon={<Play strokeWidth={1.5} />}
              disabled={!start.ok}
              busy={cmd.isBusy('game.start')}
              onClick={() => void cmd.run({ type: 'game.start' })}
              aria-describedby={start.ok ? undefined : 'start-blocked'}
            >
              {t('lobby.start')}
            </Button>
            {start.ok ? null : (
              <p id="start-blocked" className="text-sm font-medium text-ink">
                {start.reason === 'teams'
                  ? t('lobby.startNeedsTeams')
                  : t('lobby.startNeedsPlayers', { count: start.count })}
              </p>
            )}
          </div>
          {start.ok && (start.empty > 0 || start.waiting > 0) ? (
            <ul className="grid gap-1.5 text-[0.8125rem] text-muted">
              {start.empty > 0 ? (
                <li className="flex items-start gap-2">
                  <Info aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                  {t('lobby.emptyTeamsHint')}
                </li>
              ) : null}
              {start.waiting > 0 ? (
                <li className="flex items-start gap-2">
                  <TriangleAlert
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-warning"
                    strokeWidth={1.5}
                  />
                  {t('lobby.unassignedWarning', { count: start.waiting })}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="lg:col-start-2 lg:row-start-2 lg:border-l lg:border-line lg:pl-8 lg:pt-6">
        <InvitePanel room={room} part="manage" />
      </div>
    </div>
  );
}
