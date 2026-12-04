import type { PublicPlayer, PublicView } from '@bidrix/game-engine';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';
import { Panel } from './StageBoard.tsx';
import { useShows, useSize, useStageEnv } from './stageEnv.ts';
import { isSolo } from './stageView.ts';

export interface StageRoom {
  name: string;
  /** Nur Präsentationslinks kennen Code, Adresse und QR. */
  code?: string;
  joinUrl?: string;
  qrSrc?: string;
}

function JoinInfo({ code, joinUrl, qrSrc }: { code: string; joinUrl: string; qrSrc?: string }) {
  const { t } = useTranslation();
  const size = useSize();
  const shortUrl = joinUrl.replace(/^https?:\/\//u, '');
  return (
    <div className={cx('flex items-end', size('gap-12', 'flex-wrap gap-5'))}>
      <div className={cx('grid', size('gap-6', 'gap-3'))}>
        <p className={cx('font-display font-bold text-accent-ink', size('text-[44px]', 'text-xl'))}>
          {t('stage.join.title')}
        </p>
        <p
          role="img"
          aria-label={t('stage.join.code', { code })}
          className={cx('flex font-mono font-bold', size('gap-3', 'gap-1.5'))}
        >
          {Array.from(code).map((c, i) => (
            <span
              key={i}
              aria-hidden
              className={cx(
                'grid place-items-center rounded-sm bg-[#FBF7F2] text-[#14110F]',
                size('h-[140px] w-[104px] text-[96px]', 'h-14 w-11 text-3xl'),
              )}
            >
              {c}
            </span>
          ))}
        </p>
        <p className={cx('font-mono font-medium text-muted', size('text-[32px]', 'text-sm'))}>{shortUrl}</p>
      </div>
      {qrSrc ? (
        <span className={cx('shrink-0 rounded-md bg-white', size('p-5', 'p-3'))}>
          <img
            src={qrSrc}
            alt={t('stage.join.qr')}
            className={cx('block', size('size-[300px]', 'size-40'))}
            width={300}
            height={300}
          />
        </span>
      ) : null}
    </div>
  );
}

function PlayerChip({ p }: { p: PublicPlayer }) {
  const { t } = useTranslation();
  const size = useSize();
  return (
    <li
      className={cx(
        'flex items-center rounded-full bg-surface-2',
        size('h-[60px] gap-3 pr-6 pl-2 text-[28px]', 'h-10 gap-2 pr-3 pl-1 text-sm'),
      )}
    >
      <Avatar seed={p.avatarSeed} name={p.name} size={useStageEnv().variant === 'display' ? 44 : 32} />
      <span className="truncate font-semibold">{p.name}</span>
      {p.ready ? (
        <Check
          aria-label={t('stage.lobby.ready')}
          strokeWidth={2.75}
          className="size-[0.9em] shrink-0 text-success"
        />
      ) : null}
    </li>
  );
}

/** Wer ist da: im Teammodus je Team mit Mitgliedern (plus „Ohne Team“), sonst alle Spieler. */
function Roster({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const size = useSize();
  const solo = isSolo(view);
  const label = solo ? t('stage.sides.solo') : t('stage.sides.teams');
  if (view.players.length === 0 && view.sides.length === 0)
    return <p className={cx('text-muted', size('text-[32px]', 'text-base'))}>{t('stage.lobby.waiting')}</p>;
  if (solo || view.sides.length === 0)
    return (
      <ul aria-label={label} className={cx('flex flex-wrap content-start', size('gap-3', 'gap-2'))}>
        {view.players.map((p) => (
          <PlayerChip key={p.id} p={p} />
        ))}
      </ul>
    );
  const unassigned = view.players.filter((p) => !view.sides.some((s) => s.id === p.sideId));
  const groups: { id: string; name: string; color: string | null; members: PublicPlayer[] }[] = [
    ...view.sides.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      members: view.players.filter((p) => p.sideId === s.id),
    })),
    ...(unassigned.length > 0
      ? [{ id: '-', name: t('stage.lobby.unassigned'), color: null, members: unassigned }]
      : []),
  ];
  return (
    <ul aria-label={label} className={cx('grid content-start', size('gap-6', 'gap-3'))}>
      {groups.map((g) => (
        <li key={g.id} data-team={g.color ?? undefined} className={cx('grid', size('gap-3', 'gap-1.5'))}>
          <p
            className={cx(
              'flex items-center font-display font-bold',
              size('gap-3 text-[36px]', 'gap-2 text-lg'),
            )}
          >
            {g.color ? (
              <span aria-hidden className={cx('shrink-0 rounded-full bg-team', size('size-6', 'size-3.5'))} />
            ) : null}
            <span className={cx(!g.color && 'text-muted')}>{g.name}</span>
          </p>
          {g.members.length > 0 ? (
            <ul className={cx('flex flex-wrap', size('gap-2.5', 'gap-1.5'))}>
              {g.members.map((p) => (
                <PlayerChip key={p.id} p={p} />
              ))}
            </ul>
          ) : (
            <p className={cx('text-muted', size('text-[26px]', 'text-sm'))}>{t('stage.side.noMembers')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Lobby: Raumname groß, wie man beitritt (nur Präsentation), und wer schon da ist. */
export function StageLobby({ view, room }: { view: PublicView; room: StageRoom | null }) {
  const { t } = useTranslation();
  const shows = useShows();
  const size = useSize();
  const join = shows('join') && room?.code && room.joinUrl ? room : null;
  return (
    <div
      className={cx(
        'grid min-h-0',
        size(cx('h-full gap-8', shows('players') && 'grid-cols-[minmax(0,1fr)_640px]'), 'gap-3'),
      )}
    >
      <Panel as="section" className={cx('grid content-between', size('gap-10 p-14', 'gap-6 p-5'))}>
        <div className={cx('grid', size('gap-4', 'gap-2'))}>
          <h1
            className={cx(
              'font-display font-extrabold text-balance',
              size('text-[96px] leading-[1.02]', 'text-3xl leading-tight md:text-5xl'),
            )}
          >
            {room?.name ?? ''}
          </h1>
          <p className={cx('text-muted', size('text-[32px]', 'text-base'))}>{t('stage.lobby.lead')}</p>
        </div>
        {join?.code && join.joinUrl ? (
          <JoinInfo code={join.code} joinUrl={join.joinUrl} qrSrc={join.qrSrc} />
        ) : null}
      </Panel>
      {shows('players') ? (
        <Panel
          as="aside"
          className={cx('grid min-h-0 content-start overflow-hidden', size('gap-6 p-10', 'gap-3 p-4'))}
        >
          <p className={cx('lx-num font-semibold text-muted', size('text-[28px]', 'text-sm'))}>
            {t('stage.lobby.playerCount', { count: view.players.length })}
          </p>
          <Roster view={view} />
        </Panel>
      ) : null}
    </div>
  );
}
