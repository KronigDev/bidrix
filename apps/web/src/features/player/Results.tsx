import type { Results as ResultsData } from '@bidrix/game-engine';
import { Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Standings } from './Standings.tsx';

/** Spielende: eigene Platzierung groß, darunter der Endstand. */
export function Results({ results, meId }: { results: ResultsData; meId: string }) {
  const { t } = useTranslation();
  const mine = results.ranking.find((r) => r.playerId === meId);
  const won = results.winners.includes(meId);
  return (
    <div className="grid gap-6">
      {mine ? (
        <section className="lx-board grid gap-1 rounded-lg bg-board px-5 py-6 text-board-ink">
          <p className="flex items-center gap-2 font-display text-3xl font-semibold">
            {won ? <Trophy aria-hidden strokeWidth={1.5} className="size-7" /> : null}
            <span className="lx-num">
              {t('player.results.place', { place: mine.place, total: results.ranking.length })}
            </span>
          </p>
          {won ? <p className="font-medium">{t('player.results.won')}</p> : null}
          <p className="lx-num text-sm text-board-muted">
            {t('player.results.points', { count: mine.score })} ·{' '}
            {t('player.results.stats', { correct: mine.correct, wrong: mine.wrong })}
          </p>
        </section>
      ) : null}
      <Standings results={results} meId={meId} final />
    </div>
  );
}
