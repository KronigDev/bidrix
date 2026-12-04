import type { Results } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';

/**
 * Rangliste der Seiten mit geteilten Plätzen („1, 1, 3“). Die eigene Seite ist markiert: Rahmen, „ihr“/„du“ und
 * `aria-current` – nicht nur Farbe. Teamfarbe immer mit Namen.
 */
export function Standings({
  results,
  sideId,
  solo,
  final = false,
}: {
  results: Results;
  sideId: string | null;
  solo: boolean;
  final?: boolean;
}) {
  const { t } = useTranslation();
  const title = t(final ? 'player.standings.final' : 'player.standings.title');
  return (
    <section aria-labelledby="standings-title" className="grid gap-2">
      <h2 id="standings-title" className="font-display text-lg font-bold">
        {title}
      </h2>
      <ol aria-label={title} className="grid gap-1.5">
        {results.rows.map((row) => {
          const mine = row.sideId === sideId;
          return (
            <li
              key={row.sideId}
              data-team={row.color}
              aria-current={mine || undefined}
              className={cx(
                'lx-plate flex min-h-14 items-center gap-3 px-3 py-2',
                mine && 'border-2 border-accent-ink',
              )}
            >
              <span className="lx-figure w-8 shrink-0 text-center text-2xl">{row.rank}</span>
              <span aria-hidden className="size-3 shrink-0 rounded-full bg-team ring-1 ring-team-ink" />
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-semibold">
                  {row.name}
                  {mine ? (
                    <span className="font-normal text-muted">
                      {' '}
                      ({t(`player.standings.you.${solo ? 'solo' : 'team'}`)})
                    </span>
                  ) : null}
                </span>
                {!solo && row.memberNames.length > 0 ? (
                  <span className="truncate text-xs text-faint">{row.memberNames.join(', ')}</span>
                ) : null}
              </span>
              <span className="lx-num shrink-0 font-display text-lg font-bold">
                {t('player.standings.points', { count: row.score })}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
