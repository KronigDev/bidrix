import { Check, Clock, Gavel, Trophy, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, cx, TeamChip } from '../../ui/index.ts';
import { formatNumber } from '../settings/format.ts';
import { colorByName, type GameDetails, type HistoryRound, type Standing } from './historyData.ts';

/** Seitenname mit Teamfarbe (falls bekannt); die Farbe steht nie allein. */
function SideName({ name, color }: { name: string; color: ReturnType<ReturnType<typeof colorByName>> }) {
  if (!color) return <span className="font-semibold text-ink">{name}</span>;
  return <TeamChip color={color} name={name} size="sm" />;
}

function signed(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { signDisplay: 'exceptZero' }).format(n);
}

function FinalStandings({ standings, lang }: { standings: Standing[]; lang: string }) {
  const { t } = useTranslation();
  if (standings.length === 0) return <p className="text-sm text-muted">{t('history.noRanking')}</p>;
  return (
    <ol className="grid gap-1.5">
      {standings.map((s) => (
        <li
          key={s.key}
          className={cx(
            'grid grid-cols-[2rem_1fr_auto] items-start gap-x-3 rounded-sm px-2.5 py-2',
            s.winner ? 'border-2 border-ink bg-surface' : 'border border-line',
          )}
        >
          <span className="lx-num pt-0.5 text-right font-display text-lg font-bold leading-6 text-muted">
            {t('history.rank', { rank: s.rank })}
          </span>
          <span className="grid min-w-0 gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              {s.color ? (
                <TeamChip color={s.color} name={s.name} size="sm" className="min-w-0 truncate" />
              ) : (
                <span className="truncate font-semibold">{s.name}</span>
              )}
              {s.winner ? (
                <Trophy
                  role="img"
                  aria-label={t('history.winnerMark')}
                  strokeWidth={1.5}
                  className="size-4 shrink-0 text-accent-ink"
                />
              ) : null}
            </span>
            {s.members.length > 0 && !(s.members.length === 1 && s.members[0] === s.name) ? (
              <span className="text-xs text-muted">{s.members.join(', ')}</span>
            ) : null}
          </span>
          <span className="lx-num pt-0.5 font-display text-lg font-bold leading-6">
            {formatNumber(s.score, lang)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Ladder({ round, colorOf }: { round: HistoryRound; colorOf: ReturnType<typeof colorByName> }) {
  const { t } = useTranslation();
  if (round.bids.length === 0) return null;
  return (
    <div className="grid gap-1.5">
      <h5 className="text-xs font-medium text-muted">{t('history.bids')}</h5>
      <ol aria-label={t('history.bidsLabel')} className="flex flex-wrap gap-1.5">
        {round.bids.map((b, i) => {
          const pass = b.amount === null;
          const c = colorOf(b.name);
          return (
            <li
              key={i}
              data-team={c ?? undefined}
              className={cx(
                'inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs',
                pass ? 'lx-state-pending border-2 text-muted' : 'border border-line bg-surface text-ink',
              )}
            >
              {c ? (
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-team ring-1 ring-black/20" />
              ) : null}
              <span className="min-w-0 truncate font-medium">{b.name}</span>
              {pass ? (
                <span className="shrink-0">{t('history.pass')}</span>
              ) : (
                <span className="lx-num shrink-0 font-display text-sm font-bold">{b.amount}</span>
              )}
              {b.timeout ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-warning">
                  <Clock aria-hidden strokeWidth={1.5} className="size-3.5" />
                  {t('history.timeout')}
                </span>
              ) : null}
              {b.award ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-accent-ink">
                  <Gavel aria-hidden strokeWidth={1.5} className="size-3.5" />
                  {t('history.award')}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RoundCard({
  round,
  n,
  maxStrikes,
  colorOf,
  lang,
}: {
  round: HistoryRound;
  n: number;
  maxStrikes: number | null;
  colorOf: ReturnType<typeof colorByName>;
  lang: string;
}) {
  const { t } = useTranslation();
  const proof =
    round.correct !== null && round.bid !== null
      ? t('history.proof', { correct: round.correct, target: round.bid })
      : null;
  const strikes =
    round.strikes === null
      ? null
      : maxStrikes === null
        ? t('history.strikes', { count: round.strikes })
        : t('history.strikesOf', { count: round.strikes, max: maxStrikes });
  const reason =
    round.reason === 'timeout' || round.reason === 'host' ? t(`history.reason.${round.reason}`) : null;
  return (
    <li className="lx-plate grid gap-3 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-muted">
          {round.tiebreak ? t('history.tiebreak') : t('history.round', { n })}
        </h4>
        {round.result === 'success' ? (
          <Badge tone="success" icon={<Check aria-hidden strokeWidth={2} />}>
            {t('history.success')}
          </Badge>
        ) : round.result === 'failure' ? (
          <Badge tone="danger" icon={<X aria-hidden strokeWidth={2} />}>
            {t('history.failure')}
          </Badge>
        ) : (
          <Badge>{t('history.noResult')}</Badge>
        )}
      </div>
      <p className="font-medium text-ink">{round.prompt || t('history.noPrompt')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm sm:gap-x-6">
        <dt className="text-muted">{t('history.bid')}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {round.bid !== null ? (
            <>
              <span className="lx-num font-display text-base font-bold">{round.bid}</span>
              {round.bidderName ? (
                <SideName name={round.bidderName} color={colorOf(round.bidderName)} />
              ) : null}
            </>
          ) : (
            <span className="text-muted">{t('history.noBid')}</span>
          )}
        </dd>
        {proof || strikes ? (
          <>
            <dt className="text-muted">{t('history.proofLabel')}</dt>
            <dd className="lx-num">{[proof, strikes, reason].filter(Boolean).join(' · ')}</dd>
          </>
        ) : null}
        <dt className="text-muted">{t('history.pointsLabel')}</dt>
        <dd className="flex flex-wrap gap-x-3 gap-y-1">
          {round.awards.length > 0 ? (
            round.awards.map((a) => (
              <span key={a.name} className="inline-flex items-center gap-1.5">
                <span className="lx-num font-semibold text-ink">{signed(a.points, lang)}</span>
                <span>{a.name}</span>
              </span>
            ))
          ) : (
            <span className="text-muted">{t('history.noPoints')}</span>
          )}
        </dd>
      </dl>
      <Ladder round={round} colorOf={colorOf} />
    </li>
  );
}

/** Aufgeklappter Verlaufseintrag: Endstand mit geteilten Rängen und jede gewertete Runde. */
export function HistoryDetails({ details, lang, id }: { details: GameDetails; lang: string; id: string }) {
  const { t } = useTranslation();
  const colorOf = colorByName(details.standings);
  // Stechen zählt nicht als reguläre Runde.
  const numbers = details.rounds.map(
    (_, i) => details.rounds.slice(0, i + 1).filter((r) => !r.tiebreak).length,
  );
  return (
    <div
      id={id}
      className="grid gap-6 border-t border-line px-3 py-5 sm:px-4 lg:grid-cols-[minmax(15rem,20rem)_1fr]"
    >
      <section aria-labelledby={`${id}-final`} className="grid content-start gap-3">
        <h3 id={`${id}-final`} className="font-semibold">
          {details.tie ? t('history.finalTie') : t('history.final')}
        </h3>
        <FinalStandings standings={details.standings} lang={lang} />
      </section>
      <section aria-labelledby={`${id}-rounds`} className="grid content-start gap-3">
        <h3 id={`${id}-rounds`} className="font-semibold">
          {t('history.roundsTitle')}
        </h3>
        {details.rounds.length === 0 ? (
          <p className="text-sm text-muted">{t('history.noRounds')}</p>
        ) : (
          <ol className="grid gap-3">
            {details.rounds.map((r, i) => (
              <RoundCard
                key={i}
                round={r}
                n={numbers[i] ?? i + 1}
                maxStrikes={details.maxStrikes}
                colorOf={colorOf}
                lang={lang}
              />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
