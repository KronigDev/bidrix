import type { Results as ResultsData } from '@bidrix/game-engine';
import { Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Standings } from './Standings.tsx';

/** Spielende: eigene Platzierung groß auf der Tafel, darunter der Endstand. */
export function Results({
  results,
  sideId,
  solo,
}: {
  results: ResultsData;
  sideId: string | null;
  solo: boolean;
}) {
  const { t } = useTranslation();
  const mine = results.rows.find((r) => r.sideId === sideId);
  const won = sideId !== null && results.winners.includes(sideId);
  return (
    <div className="grid gap-6">
      {mine ? (
        <section className="lx-board grid gap-1.5 rounded-lg bg-board px-5 py-6 text-board-ink">
          <p className="flex items-center gap-2 font-display text-3xl font-bold">
            {won ? <Trophy aria-hidden strokeWidth={1.75} className="size-7" /> : null}
            <span className="lx-num">
              {t('player.results.place', { place: mine.rank, total: results.rows.length })}
            </span>
          </p>
          {won ? (
            <p className="font-semibold">
              {results.tie ? t('player.results.tie') : t(`player.results.won.${solo ? 'solo' : 'team'}`)}
            </p>
          ) : null}
          <p className="lx-num text-sm text-board-muted">
            {t('player.results.points', { count: mine.score })}
          </p>
        </section>
      ) : null}
      <Standings results={results} sideId={sideId} solo={solo} final />
    </div>
  );
}
