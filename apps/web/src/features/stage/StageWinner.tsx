import type { Results } from '@bidrix/game-engine';
import { Trophy } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { LabeledName, Panel } from './StageBoard.tsx';
import { StandingsList } from './StageStandings.tsx';
import { EASE_OUT, useSize, useStageEnv } from './stageEnv.ts';

/**
 * Spielende: Siegertitel (bei geteiltem Sieg „Geteilter Sieg“ und alle Sieger), daneben gestaffelt der Endstand.
 * Kein Konfetti – die Bühne bleibt ruhig.
 */
export function StageWinner({ results }: { results: Results }) {
  const { t } = useTranslation();
  const { reduced } = useStageEnv();
  const size = useSize();
  const winners = results.rows.filter((r) => results.winners.includes(r.sideId));
  const first = winners[0];
  // Lange Namen (bis 40 Zeichen): kleiner und bis drei Zeilen, damit der Name statt nur sein Anfang zu lesen ist.
  const long = !results.tie && (first?.name.length ?? 0) > 16;
  const title =
    !results.tie && first ? (
      <LabeledName label={t('stage.winner')} name={first.name} clamp={long ? 3 : 2} />
    ) : (
      t('stage.winners')
    );
  return (
    <div
      className={cx('grid min-h-0', size('h-full grid-cols-[minmax(0,1fr)_minmax(0,820px)] gap-8', 'gap-3'))}
    >
      <Panel as="section" className={cx('grid content-center', size('gap-8 px-16', 'gap-3 p-6'))}>
        <motion.div
          className={cx('grid justify-items-start', size('gap-8', 'gap-3'))}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
          transition={{ duration: reduced ? 0.2 : 0.4, ease: EASE_OUT }}
        >
          <Trophy
            aria-hidden
            strokeWidth={1.5}
            className={cx('text-accent-ink', size('size-32', 'size-12'))}
          />
          <h2
            className={cx(
              'font-display font-extrabold text-balance',
              size(
                long ? 'text-[76px] leading-[1.05]' : 'text-[104px] leading-[1.02]',
                'text-4xl leading-tight md:text-6xl',
              ),
            )}
          >
            {title}
          </h2>
          {results.tie ? (
            <ul className={cx('flex flex-wrap', size('gap-3', 'gap-2'))}>
              {winners.map((w) => (
                <li
                  key={w.sideId}
                  data-team={w.color}
                  className={cx(
                    'flex items-center rounded-full bg-surface-2 font-display font-bold',
                    size('h-16 gap-3 px-6 text-[36px]', 'h-9 gap-2 px-3 text-base'),
                  )}
                >
                  <span aria-hidden className="size-[0.6em] rounded-full bg-team" />
                  {w.name}
                </li>
              ))}
            </ul>
          ) : null}
        </motion.div>
      </Panel>
      <Panel as="section" className={cx('grid content-center', size('gap-6 p-10', 'gap-3 p-4'))}>
        <h3 className={cx('font-display font-bold text-muted', size('text-[36px]', 'text-lg'))}>
          {t('stage.final')}
        </h3>
        <StandingsList rows={results.rows} delay={0.35} label={t('stage.final')} />
      </Panel>
    </div>
  );
}
