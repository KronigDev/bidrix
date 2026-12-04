import type { ResultRow } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';
import { RollingNumber } from './RollingNumber.tsx';
import { EASE_OUT, useShows, useStageEnv } from './stageEnv.ts';

function rowSize(n: number) {
  if (n <= 5)
    return {
      row: 'h-[96px]',
      place: 'w-20 text-[44px]',
      avatar: 60,
      name: 'text-[36px]',
      score: 'text-[48px]',
    };
  if (n <= 8)
    return {
      row: 'h-[72px]',
      place: 'w-16 text-[34px]',
      avatar: 48,
      name: 'text-[30px]',
      score: 'text-[38px]',
    };
  return {
    row: 'h-[52px]',
    place: 'w-14 text-[26px]',
    avatar: 36,
    name: 'text-[22px]',
    score: 'text-[28px]',
  };
}

/** Rangliste als Schilderreihe; Zeilen erscheinen gestaffelt (reduzierte Bewegung: nur Einblenden). */
export function StandingsList({
  ranking,
  label,
  delay = 0,
}: {
  ranking: ResultRow[];
  label: string;
  delay?: number;
}) {
  const { t } = useTranslation();
  const { variant, reduced } = useStageEnv();
  const shows = useShows();
  const display = variant === 'display';
  const size = rowSize(ranking.length);
  return (
    <ol aria-label={label} className={cx('grid content-start', display ? 'gap-3' : 'gap-2')}>
      {ranking.map((r, i) => (
        <motion.li
          key={r.playerId}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0.18 : 0.32, ease: EASE_OUT, delay: delay + i * 0.06 }}
          className={cx(
            'flex items-center rounded-sm',
            display ? cx(size.row, 'gap-5 pr-6') : 'h-14 gap-3 pr-3',
            r.place === 1 ? 'lx-plate border-white text-ink' : 'bg-black/15 text-board-ink',
          )}
        >
          <span
            className={cx(
              'lx-num grid h-full shrink-0 place-items-center rounded-l-sm font-display font-semibold',
              display ? size.place : 'w-10 text-lg',
              r.place === 1 ? 'bg-board text-board-ink' : 'bg-black/15',
            )}
          >
            {r.place}
          </span>
          <Avatar
            seed={r.avatarSeed}
            name={r.name}
            size={display ? size.avatar : 32}
            className="ring-1 ring-white/40"
          />
          <span className={cx('min-w-0 flex-1 truncate font-semibold', display ? size.name : 'text-base')}>
            {r.name}
          </span>
          {shows('scores') ? (
            <>
              <RollingNumber
                value={r.score}
                className={cx('font-display font-semibold', display ? size.score : 'text-xl')}
              />
              <span className="sr-only">{t('stage.score', { count: r.score })}</span>
            </>
          ) : null}
        </motion.li>
      ))}
    </ol>
  );
}

export function StageStandings({ ranking }: { ranking: ResultRow[] }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  return (
    <section
      className={cx(
        'mx-auto grid w-full content-start',
        display ? 'h-full max-w-[1240px] content-center gap-10' : 'gap-4',
      )}
    >
      <h2
        className={cx(
          'font-display font-semibold',
          display ? 'text-[64px] leading-none' : 'text-2xl md:text-4xl',
        )}
      >
        {t('stage.standings')}
      </h2>
      <StandingsList ranking={ranking} label={t('stage.standings')} />
    </section>
  );
}
