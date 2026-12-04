import type { PlayerView } from '@bidrix/game-engine';
import { Check, CircleDashed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, cx } from '../../ui/index.ts';

interface LobbyProps {
  view: PlayerView;
  onReady: (ready: boolean) => void;
  busy: boolean;
}

/** Lobby: Raum, eigene Plakette, Bereit-Schalter und wer schon da ist. */
export function PlayerLobby({ view, onReady, busy }: LobbyProps) {
  const { t } = useTranslation();
  const me = view.players.find((p) => p.id === view.me.playerId);
  const ready = me?.ready ?? false;
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h1 className="font-display text-2xl font-semibold">{t('player.lobby.title')}</h1>
        <p className="text-muted">{t('player.lobby.body')}</p>
      </section>

      {me ? (
        <div className="flex items-center gap-3">
          <Avatar seed={me.avatarSeed} name={me.name} size={48} />
          <p className="min-w-0 flex-1 truncate text-lg font-semibold">{me.name}</p>
        </div>
      ) : null}

      <Button
        variant={ready ? 'secondary' : 'primary'}
        size="lg"
        aria-pressed={ready}
        busy={busy}
        icon={ready ? <Check strokeWidth={2} /> : undefined}
        onClick={() => {
          onReady(!ready);
        }}
        className={cx('w-full', ready && 'border-success text-success')}
      >
        {t('player.lobby.ready')}
      </Button>

      <section aria-labelledby="lobby-players" className="grid gap-2">
        <h2 id="lobby-players" className="text-sm font-semibold">
          {t('player.lobby.players', { count: view.players.length })}
        </h2>
        <ul className="divide-y divide-line rounded-sm border border-line bg-surface">
          {view.players.map((p) => (
            <li key={p.id} className="flex min-h-12 items-center gap-3 px-3 py-2">
              <Avatar seed={p.avatarSeed} name={p.name} size={32} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {p.name}
                {p.id === view.me.playerId ? (
                  <span className="font-normal text-muted"> ({t('player.lobby.you')})</span>
                ) : null}
              </span>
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
          ))}
        </ul>
      </section>
    </div>
  );
}
