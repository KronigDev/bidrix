import type { PublicPlayer } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';
import { useShows, useStageEnv } from './stageEnv.ts';

export interface StageRoom {
  name: string;
  /** Nur Präsentationslinks kennen Code, Adresse und QR. */
  code?: string;
  joinUrl?: string;
  qrSrc?: string;
}

function JoinInfo({ code, joinUrl, qrSrc }: { code: string; joinUrl: string; qrSrc?: string }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  const shortUrl = joinUrl.replace(/^https?:\/\//u, '');
  return (
    <div className={cx('flex items-center', display ? 'gap-14' : 'flex-wrap gap-6')}>
      <div className={cx('grid', display ? 'gap-6' : 'gap-3')}>
        <p className={cx('font-semibold', display ? 'text-[34px]' : 'text-lg')}>{t('stage.join.title')}</p>
        <p
          role="img"
          aria-label={t('stage.join.code', { code })}
          className={cx('flex font-mono font-bold text-ink', display ? 'gap-3' : 'gap-1.5')}
        >
          {Array.from(code).map((c, i) => (
            <span
              key={i}
              aria-hidden
              className={cx(
                'lx-plate grid place-items-center border-white',
                display ? 'h-[148px] w-[112px] text-[104px]' : 'h-14 w-11 text-3xl',
              )}
            >
              {c}
            </span>
          ))}
        </p>
        <p className={cx('font-mono font-medium text-board-muted', display ? 'text-[30px]' : 'text-sm')}>
          {shortUrl}
        </p>
      </div>
      {qrSrc ? (
        <span className={cx('lx-plate shrink-0 border-white', display ? 'p-5' : 'p-3')}>
          <img
            src={qrSrc}
            alt={t('stage.join.qr')}
            className={cx('block', display ? 'size-[380px]' : 'size-40')}
            width={300}
            height={300}
          />
        </span>
      ) : null}
    </div>
  );
}

function LobbyPlayers({ players }: { players: PublicPlayer[] }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  if (players.length === 0)
    return (
      <p className={cx('text-board-muted', display ? 'text-[30px]' : 'text-base')}>{t('stage.waiting')}</p>
    );
  return (
    <div className={cx('grid', display ? 'gap-5' : 'gap-3')}>
      <p className={cx('font-semibold text-board-muted', display ? 'text-[26px]' : 'text-sm')}>
        {t('stage.playerCount', { count: players.length })}
      </p>
      <ul aria-label={t('stage.players')} className={cx('flex flex-wrap', display ? 'gap-3' : 'gap-2')}>
        {players.map((p) => (
          <li
            key={p.id}
            className={cx(
              'lx-plate flex items-center border-white text-ink',
              display ? 'h-[72px] gap-3 pr-6 pl-2.5' : 'h-11 gap-2 pr-3 pl-1.5',
            )}
          >
            <Avatar seed={p.avatarSeed} name={p.name} size={display ? 52 : 32} />
            <span className={cx('font-semibold', display ? 'text-[28px]' : 'text-base')}>{p.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lobby: Raumname groß, wie man beitritt, und wer schon da ist. */
export function StageLobby({ room, players }: { room: StageRoom | null; players: PublicPlayer[] }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const shows = useShows();
  const display = variant === 'display';
  const join = shows('join') && room?.code && room.joinUrl ? room : null;
  return (
    <section className={cx('grid content-between', display ? 'h-full gap-12' : 'gap-8')}>
      <div className={cx('grid', display ? 'gap-12' : 'gap-6')}>
        <div className="grid gap-3">
          <h1
            className={cx(
              'font-display font-bold text-balance',
              display ? 'text-[96px] leading-[1.02]' : 'text-3xl leading-tight md:text-5xl',
            )}
          >
            {room?.name ?? ''}
          </h1>
          <p className={cx('text-board-muted', display ? 'text-[30px]' : 'text-base')}>
            {t('stage.lobbyLead')}
          </p>
        </div>
        {join?.code && join.joinUrl ? (
          <JoinInfo code={join.code} joinUrl={join.joinUrl} qrSrc={join.qrSrc} />
        ) : null}
      </div>
      {shows('players') ? <LobbyPlayers players={players} /> : null}
    </section>
  );
}
