import type { PlayerView } from '@bidrix/game-engine';
import { Check, CircleDashed } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, cx, TeamChip } from '../../ui/index.ts';
import { sideOf } from './PlayerStatus.tsx';

interface LobbyProps {
  view: PlayerView;
  onReady: (ready: boolean) => void;
  readyBusy: boolean;
  /** Teamwahl; `null` = nicht möglich (Einzelmodus, Spiel läuft schon mit Team). */
  onChooseTeam: ((teamId: string) => void) | null;
  teamBusy: boolean;
}

/** Lobby: eigene Plakette, Teamwahl als große Auswahlflächen, Bereit-Schalter, wer schon da ist. */
export function PlayerLobby({ view, onReady, readyBusy, onChooseTeam, teamBusy }: LobbyProps) {
  const { t } = useTranslation();
  const groupId = useId();
  const me = view.players.find((p) => p.id === view.me.playerId);
  const ready = me?.ready ?? false;
  const mySide = sideOf(view, view.me.sideId);
  const teams = view.config.teamMode === 'teams';
  const inLobby = view.phase === 'lobby';
  // Teilt die Regie ein, gibt es nichts zu tippen – nur den Hinweis (kein Umweg über eine Ablehnung).
  const hostAssigns = view.config.teamSelection !== 'players';

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h1 className="font-display text-3xl font-bold">{t('player.lobby.title')}</h1>
        <p className="text-muted">{t('player.lobby.body')}</p>
      </section>

      {me ? (
        <div className="flex items-center gap-3">
          <Avatar seed={me.avatarSeed} name={me.name} size={48} />
          <div className="grid min-w-0 flex-1 gap-1">
            <p className="truncate text-lg font-semibold">{me.name}</p>
            {teams ? (
              mySide ? (
                <TeamChip color={mySide.color} name={mySide.name} size="sm" className="justify-self-start" />
              ) : (
                <p className="text-sm text-muted">{t('player.lobby.noTeam')}</p>
              )
            ) : null}
          </div>
        </div>
      ) : null}

      {teams && hostAssigns && !mySide ? <p className="text-muted">{t('player.lobby.hostAssigns')}</p> : null}

      {teams && !hostAssigns && onChooseTeam && view.sides.length > 0 ? (
        <fieldset className="grid gap-2" aria-describedby={`${groupId}-hint`} disabled={teamBusy}>
          <legend className="mb-1 font-display text-lg font-bold">{t('player.lobby.chooseTeam')}</legend>
          <p id={`${groupId}-hint`} className="-mt-1 mb-1 text-sm text-muted">
            {t('player.lobby.chooseHint')}
          </p>
          <div className="grid gap-2 xs:grid-cols-2">
            {view.sides.map((x) => {
              const members = view.players.filter((p) => p.sideId === x.id);
              const checked = x.id === view.me.sideId;
              return (
                <label
                  key={x.id}
                  data-team={x.color}
                  className={cx(
                    'lx-press relative flex min-h-16 cursor-pointer items-center gap-3 rounded-md border-2 bg-surface px-3 py-2.5 select-none',
                    'transition-[border-color,background-color,transform] duration-(--lx-dur-fast)',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                    'has-[:disabled]:cursor-not-allowed',
                    checked ? 'border-team-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <input
                    type="radio"
                    name={groupId}
                    value={x.id}
                    checked={checked}
                    onChange={() => {
                      onChooseTeam(x.id);
                    }}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={cx(
                      'grid size-6 shrink-0 place-items-center rounded-full border-2',
                      checked ? 'border-team-ink bg-team text-team-on' : 'border-state',
                    )}
                  >
                    {checked ? <Check strokeWidth={3} className="size-3.5" /> : null}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-semibold text-team-ink">{x.name}</span>
                    <span className="truncate text-xs text-muted">
                      {members.length > 0 ? members.map((p) => p.name).join(', ') : t('player.lobby.empty')}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {inLobby ? (
        <Button
          variant={ready ? 'secondary' : 'primary'}
          size="xl"
          aria-pressed={ready}
          busy={readyBusy}
          icon={ready ? <Check strokeWidth={2.25} /> : undefined}
          onClick={() => {
            onReady(!ready);
          }}
          className={cx('w-full', ready && 'border-success text-success')}
        >
          {t('player.lobby.ready')}
        </Button>
      ) : null}

      {inLobby ? (
        <section aria-labelledby="lobby-players" className="grid gap-2">
          <h2 id="lobby-players" className="text-sm font-semibold text-muted">
            {t('player.lobby.players', { count: view.players.length })}
          </h2>
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
            {view.players.map((p) => {
              const side = teams ? sideOf(view, p.sideId) : undefined;
              return (
                <li key={p.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
                  <Avatar seed={p.avatarSeed} name={p.name} size={32} />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {p.name}
                    {p.id === view.me.playerId ? (
                      <span className="font-normal text-muted"> ({t('player.lobby.you')})</span>
                    ) : null}
                  </span>
                  {side ? <TeamChip color={side.color} name={side.name} size="sm" variant="outline" /> : null}
                  {p.ready ? (
                    <span className="inline-flex items-center gap-1 text-sm text-success">
                      <Check aria-hidden strokeWidth={2} className="size-4" />
                      {t('player.lobby.isReady')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm text-faint">
                      <CircleDashed aria-hidden strokeWidth={1.5} className="size-4" />
                      {t('player.lobby.waiting')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
