import type { ResultRow } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { Panel } from './StageBoard.tsx';
import { RollingNumber } from './RollingNumber.tsx';
import { EASE_OUT, useShows, useSize, useStageEnv } from './stageEnv.ts';

function rowSize(n: number) {
  if (n <= 4)
    return {
      row: 'h-[124px] gap-8 px-8',
      rank: 'w-24 text-[88px]',
      name: 'text-[48px]',
      sub: 'text-[26px]',
      score: 'text-[88px]',
    };
  if (n <= 6)
    return {
      row: 'h-[100px] gap-6 px-7',
      rank: 'w-20 text-[64px]',
      name: 'text-[40px]',
      sub: 'text-[24px]',
      score: 'text-[68px]',
    };
  if (n <= 9)
    return {
      row: 'h-[72px] gap-5 px-6',
      rank: 'w-16 text-[48px]',
      name: 'text-[32px]',
      sub: 'text-[24px]',
      score: 'text-[52px]',
    };
  return {
    row: 'h-[56px] gap-4 px-5',
    rank: 'w-12 text-[34px]',
    name: 'text-[26px]',
    sub: 'hidden',
    score: 'text-[38px]',
  };
}

/**
 * Rangliste der Seiten mit geteilten Rängen („1, 1, 3“). Platz 1 liegt auf Papier, der Rest auf dunklen Zeilen;
 * Zeilen erscheinen gestaffelt von unten (reduzierte Bewegung: nur Einblenden).
 */
export function StandingsList({
  rows,
  label,
  delay = 0,
}: {
  rows: ResultRow[];
  label: string;
  delay?: number;
}) {
  const { t } = useTranslation();
  const { reduced } = useStageEnv();
  const shows = useShows();
  const size = useSize();
  const s = rowSize(rows.length);
  return (
    <ol
      aria-label={label}
      className={cx('grid content-start', size(rows.length > 6 ? 'gap-2' : 'gap-3', 'gap-2'))}
    >
      {rows.map((r, i) => {
        const first = r.rank === 1;
        return (
          <motion.li
            key={r.sideId}
            data-rank={String(r.rank)}
            data-team={r.color}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0.18 : 0.32, ease: EASE_OUT, delay: delay + i * 0.06 }}
            className={cx(
              'flex items-center rounded-md',
              size(s.row, 'min-h-14 gap-3 px-3 py-1.5'),
              first ? 'bg-[#FBF7F2] text-[#14110F]' : 'bg-surface-2',
            )}
          >
            <span
              className={cx(
                'lx-figure shrink-0 text-center',
                size(s.rank, 'w-8 text-2xl'),
                first && 'text-[#B93A0A]',
              )}
            >
              <span className="sr-only">{t('stage.rank', { rank: r.rank })}</span>
              <span aria-hidden>{r.rank}</span>
            </span>
            <span
              aria-hidden
              className={cx('shrink-0 rounded-full bg-team ring-1 ring-black/20', size('size-7', 'size-3.5'))}
            />
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className={cx('truncate font-display font-bold', size(s.name, 'text-lg'))}>{r.name}</span>
              {r.memberNames.length > 0 && r.memberNames.join() !== r.name ? (
                <span
                  className={cx('truncate', first ? 'text-[#5E524A]' : 'text-muted', size(s.sub, 'text-xs'))}
                >
                  {r.memberNames.join(', ')}
                </span>
              ) : null}
            </span>
            {shows('scores') ? (
              <RollingNumber value={r.score} className={cx('lx-figure', size(s.score, 'text-3xl'))} />
            ) : null}
          </motion.li>
        );
      })}
    </ol>
  );
}

export function StageStandings({ rows }: { rows: ResultRow[] }) {
  const { t } = useTranslation();
  const size = useSize();
  const many = rows.length > 6;
  return (
    <Panel
      as="section"
      className={cx(
        'grid content-start',
        size(cx('mx-auto w-full max-w-[1320px] px-16', many ? 'gap-6 py-10' : 'gap-8 py-12'), 'gap-4 p-4'),
      )}
    >
      <h2
        className={cx(
          'font-display font-extrabold',
          size(many ? 'text-[56px] leading-none' : 'text-[72px] leading-none', 'text-2xl md:text-4xl'),
        )}
      >
        {t('stage.standings')}
      </h2>
      <StandingsList rows={rows} label={t('stage.standings')} />
    </Panel>
  );
}
