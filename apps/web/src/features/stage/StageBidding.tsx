import type { Bid, PublicView } from '@bidrix/game-engine';
import { MAX_BID } from '@bidrix/shared';
import { Clock, Gavel } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { LabeledName, Panel } from './StageBoard.tsx';
import { RollingNumber } from './RollingNumber.tsx';
import { useSize } from './stageEnv.ts';
import { sideById } from './stageView.ts';

/** Kleines Seitenschild in Tinte (auf Orange und auf dunklen Flächen lesbar): Farbpunkt + Name. */
export function SideTag({
  view,
  sideId,
  className,
  testId,
}: {
  view: PublicView;
  sideId: string;
  className?: string;
  testId?: string;
}) {
  const side = sideById(view, sideId);
  if (!side) return null;
  return (
    <span
      data-testid={testId}
      data-team={side.color}
      className={cx(
        'inline-flex max-w-full items-center gap-[0.45em] rounded-full bg-[#14110F] font-semibold text-[#FBF7F2]',
        className,
      )}
    >
      <span aria-hidden className="size-[0.6em] shrink-0 rounded-full bg-team" />
      <span className="truncate">{side.name}</span>
    </span>
  );
}

/** Zahlgröße der Bieterkarte nach Stellen: zwei Stellen füllen die Karte, mehr Stellen werden kleiner statt breiter. */
/**
 * Zahlgröße je Stellenzahl. Auf der Leinwand höchstens so groß, dass Ziffernband (1,08 em) und Seitenschild in die
 * Mitte der Karte passen (`cqh` des Mittelteils): Bei einer zweizeiligen Frage ist die Karte niedriger, und die
 * Zeile „Nächstes Gebot …“ darf nie unter der Kante verschwinden.
 */
function figureSize(value: number): [display: string, watch: string] {
  const digits = String(value).length;
  if (digits <= 2)
    return ['text-[length:min(380px,calc((100cqh_-_5.5rem)_/_1.08))]', 'text-[7rem] md:text-[10rem]'];
  if (digits === 3)
    return ['text-[length:min(260px,calc((100cqh_-_5.5rem)_/_1.08))]', 'text-[5rem] md:text-[7rem]'];
  return ['text-[length:min(196px,calc((100cqh_-_5.5rem)_/_1.08))]', 'text-[3.75rem] md:text-[5.25rem]'];
}

/**
 * Die Bieterkarte: Gebotsorange, Oberkante steigt nach rechts wie in der Bildmarke. Darauf das Höchstgebot sehr
 * groß (rollende Ziffern), wer es hält, und was als Nächstes gilt. Die einzige orange Fläche der Bühne.
 */
function Paddle({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const size = useSize();
  const b = view.bidding;
  if (!b) return null;
  const next =
    b.highBid === null
      ? t('stage.bidding.opening', { min: b.minNextBid })
      : t('stage.bidding.next', { min: b.minNextBid });
  return (
    <section
      aria-label={t('stage.bidding.high')}
      className={cx(
        'lx-board relative grid rounded-lg bg-board text-board-ink',
        '[clip-path:polygon(0_7%,100%_0,100%_100%,0_100%)]',
        size(
          'w-[600px] shrink-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-2 px-12 pt-20 pb-10',
          'content-between gap-2 px-5 pt-12 pb-5',
        ),
      )}
    >
      <p className={cx('font-semibold text-board-muted', size('text-[32px]', 'text-sm md:text-base'))}>
        {b.highBid === null ? t('stage.bidding.noBid') : t('stage.bidding.high')}
      </p>
      <div
        className={cx(
          'grid justify-items-start gap-3',
          // Leinwand: Mittelteil als Größencontainer, die Zahl richtet sich nach seiner Höhe.
          size('min-h-0 content-center [container-type:size]', ''),
        )}
      >
        {b.highBid === null ? (
          // Noch kein Gebot: ein leerer Strich in Zahlhöhe statt einer Ziffer.
          <span
            data-testid="high-bid"
            data-empty="true"
            data-roll="off"
            aria-hidden
            className={cx(
              'grid items-center',
              size('h-[min(410px,calc(100cqh_-_5.5rem))]', 'h-[7.5rem] md:h-[10.8rem]'),
            )}
          >
            <span className={cx('block rounded-full bg-board-ink/25', size('h-7 w-44', 'h-3 w-20'))} />
          </span>
        ) : (
          // Feste Höhe: wird die Zahl bei mehr Stellen kleiner, springt die Karte nicht.
          <span
            data-testid="high-bid-box"
            data-digits={String(b.highBid).length}
            className={cx(
              'grid items-center',
              size('h-[min(410px,calc(100cqh_-_5.5rem))]', 'h-[7.5rem] md:h-[10.8rem]'),
            )}
          >
            <RollingNumber
              testId="high-bid"
              value={b.highBid}
              className={cx('lx-figure', size(...figureSize(b.highBid)))}
            />
          </span>
        )}
        {b.highSideId ? (
          <SideTag
            key={b.highSideId}
            testId="high-side"
            view={view}
            sideId={b.highSideId}
            className={cx('lx-swap-in', size('h-16 px-6 text-[34px]', 'h-9 px-3.5 text-base'))}
          />
        ) : null}
      </div>
      <p className={cx('lx-num font-semibold', size('text-[30px]', 'text-sm md:text-base'))}>
        {next}
        {/* Bei `maxBid: 'unlimited'` meldet die Projektion `MAX_BID`: keine Grenze, die man zeigen sollte. */}
        {b.maxBid !== null && b.maxBid < MAX_BID ? ` · ${t('stage.bidding.max', { max: b.maxBid })}` : null}
      </p>
    </section>
  );
}

function rungLabel(bid: Bid, t: (k: string) => string) {
  if (bid.amount !== null) return null;
  return bid.timeout ? t('stage.bidding.timeout') : t('stage.bidding.pass');
}

/** Gebotsleiter: neueste Sprosse oben, das gültige Höchstgebot umrandet, Pässe gestrichelt. */
function Ladder({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const size = useSize();
  const b = view.bidding;
  // Nur Sprossen, die nach dem Laden dazukommen, gleiten herein.
  const [atMount] = useState(() => b?.history.length ?? 0);
  if (!b) return null;
  const rungs = b.history.map((bid, i) => ({ bid, i })).reverse();
  const highIndex = b.history.findLastIndex((h) => h.amount !== null);
  const turn = sideById(view, b.turnSideId);
  return (
    <Panel as="section" className={cx('grid min-h-0 flex-1 content-start', size('gap-6 p-8', 'gap-3 p-4'))}>
      <p
        aria-live="polite"
        className={cx(
          'flex items-center font-display font-bold',
          size('min-h-14 gap-4 text-[40px]', 'gap-2 text-xl md:text-2xl'),
          turn ? 'text-accent-ink' : 'text-muted',
        )}
      >
        {turn ? <Gavel aria-hidden strokeWidth={2} className="size-[0.9em] shrink-0" /> : null}
        {turn ? (
          <LabeledName label={t('stage.bidding.turn')} name={turn.name} clamp={2} className="leading-[1.1]" />
        ) : (
          <span className="min-w-0 truncate">
            {b.history.length === 0 ? t('stage.bidding.hostPicks') : t('stage.bidding.closing')}
          </span>
        )}
      </p>
      {rungs.length === 0 ? (
        <p className={cx('text-muted', size('text-[28px]', 'text-sm'))}>{t('stage.bidding.empty')}</p>
      ) : (
        <ol
          aria-label={t('stage.bidding.ladder')}
          className={cx(
            'grid min-h-0 content-start overflow-hidden',
            size(
              cx(
                'max-h-[560px] gap-3',
                rungs.length > 6 && '[mask-image:linear-gradient(to_bottom,#000_80%,transparent)]',
              ),
              'gap-1.5',
            ),
          )}
        >
          {rungs.map(({ bid, i }) => {
            const side = sideById(view, bid.sideId);
            const label = rungLabel(bid, t);
            const high = i === highIndex;
            return (
              <li
                key={i}
                data-team={side?.color}
                className={cx(
                  'flex items-center rounded-md border-2',
                  size('h-[76px] gap-4 px-6', 'h-11 gap-2.5 px-3'),
                  i >= atMount && 'lx-rung-in',
                  high
                    ? 'border-ink/45 bg-surface-2'
                    : label
                      ? 'lx-state-pending text-muted'
                      : 'border-transparent bg-surface-2',
                )}
              >
                <span aria-hidden className={cx('shrink-0 rounded-full bg-team', size('size-5', 'size-3'))} />
                <span
                  className={cx('min-w-0 flex-1 truncate font-semibold', size('text-[32px]', 'text-base'))}
                >
                  {side?.name ?? ''}
                </span>
                {label ? (
                  <span
                    className={cx(
                      'flex items-center gap-[0.35em] font-semibold [&>svg]:size-[1em]',
                      size('text-[28px]', 'text-sm'),
                    )}
                  >
                    {bid.timeout ? <Clock aria-hidden strokeWidth={2} /> : null}
                    {label}
                  </span>
                ) : (
                  <>
                    {bid.award ? (
                      // Zuschlag der Regie: als Wort, nicht nur als Farbe.
                      <span
                        className={cx(
                          'flex shrink-0 items-center gap-[0.35em] rounded-full border-2 border-ink/45 font-semibold [&>svg]:size-[0.9em]',
                          size('h-11 px-4 text-[26px]', 'h-7 px-2 text-xs'),
                        )}
                      >
                        <Gavel aria-hidden strokeWidth={2} />
                        {t('stage.bidding.award')}
                      </span>
                    ) : null}
                    <span
                      className={cx('lx-figure', size('text-[52px]', 'text-2xl'), high && 'text-accent-ink')}
                    >
                      {bid.amount}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

/** Bietphase: Bieterkarte mit dem Höchstgebot und daneben die Leiter. */
export function BiddingStage({ view }: { view: PublicView }) {
  const size = useSize();
  return (
    <div className={cx('flex min-h-0', size('flex-1 gap-8', 'flex-col gap-3 md:flex-row md:gap-5'))}>
      <Paddle view={view} />
      <Ladder view={view} />
    </div>
  );
}
