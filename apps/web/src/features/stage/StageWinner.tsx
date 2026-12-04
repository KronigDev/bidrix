import type { Results } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { StandingsList } from './StageStandings.tsx';
import { EASE_OUT, useStageEnv } from './stageEnv.ts';

/**
 * Siegerdarstellung: Siegertitel, daneben gestaffelt der Endstand mit Platz 1 als weißem Schild. Kein Konfetti.
 */
export function StageWinner({ results }: { results: Results }) {
  const { t } = useTranslation();
  const { variant, reduced } = useStageEnv();
  const display = variant === 'display';
  const winners = results.ranking.filter((r) => results.winners.includes(r.playerId));
  const first = winners[0];
  const title = winners.length === 1 && first ? t('stage.winner', { name: first.name }) : t('stage.winners');
  return (
    <section
      className={cx(
        'grid w-full',
        display ? 'h-full grid-cols-[minmax(0,1fr)_minmax(0,620px)] items-center gap-16' : 'gap-6',
      )}
    >
      <motion.div
        className="grid content-center justify-items-start gap-6"
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
        transition={{ duration: reduced ? 0.2 : 0.4, ease: EASE_OUT }}
      >
        <h2
          className={cx(
            'font-display font-bold text-balance',
            display ? 'text-[104px] leading-[1.02]' : 'text-4xl leading-tight md:text-6xl',
          )}
        >
          {title}
        </h2>
      </motion.div>
      <StandingsList ranking={results.ranking} delay={0.35} label={t('stage.final')} />
    </section>
  );
}
