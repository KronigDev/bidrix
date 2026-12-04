import type { Results } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';

/** Rangliste als Namensschilder; die eigene Zeile ist markiert (Rahmen + „du“, nicht nur Farbe). */
export function Standings({
  results,
  meId,
  final = false,
}: {
  results: Results;
  meId: string;
  final?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="standings-title" className="grid gap-2">
      <h2 id="standings-title" className="text-base font-semibold">
        {t(final ? 'player.standings.final' : 'player.standings.title')}
      </h2>
      <ol className="grid gap-1.5">
        {results.ranking.map((row) => {
          const mine = row.playerId === meId;
          return (
            <li
              key={row.playerId}
              aria-current={mine || undefined}
              className={cx(
                'lx-plate flex min-h-12 items-center gap-3 px-3 py-2',
                mine && 'border-accent-ink ring-1 ring-accent-ink',
              )}
            >
              <span className="lx-num w-7 font-display text-base font-semibold">{row.place}</span>
              <Avatar seed={row.avatarSeed} name={row.name} size={32} />
              <span className="min-w-0 flex-1 truncate font-medium">
                {row.name}
                {mine ? <span className="font-normal text-muted"> ({t('player.standings.you')})</span> : null}
              </span>
              <span className="lx-num font-semibold">
                {t('player.standings.points', { count: row.score })}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
