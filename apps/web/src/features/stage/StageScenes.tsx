import type { Outcome, PublicView } from '@bidrix/game-engine';
import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { BiddingStage, SideTag } from './StageBidding.tsx';
import { Panel, StageClock } from './StageBoard.tsx';
import { ProofPanel, ProofStrip, VerdictLine, verdictKey } from './StageProof.tsx';
import { StageSlots } from './StageSlots.tsx';
import { useShows, useSize, useStageEnv } from './stageEnv.ts';
import { isDenseBoard, isSolo } from './stageView.ts';

/** Frage als Paneel: `hero` im Rundenauftakt, `focus` in der Bedenkzeit, `compact` (zwei Zeilen) beim Bieten/Beweisen. */
function QuestionPanel({
  view,
  size: variant,
  className,
}: {
  view: PublicView;
  size: 'hero' | 'focus' | 'compact' | 'strip';
  className?: string;
}) {
  const { t } = useTranslation();
  const shows = useShows();
  const size = useSize();
  const q = view.question;
  if (!q || !shows('question')) return null;
  const long = q.prompt.length > 80;
  const prompt = {
    hero: size(
      long ? 'text-[64px] leading-[1.06]' : 'text-[80px] leading-[1.02]',
      'text-3xl leading-tight md:text-5xl',
    ),
    focus: size(
      long ? 'text-[48px] leading-[1.1]' : 'text-[60px] leading-[1.05]',
      'text-2xl leading-tight md:text-4xl',
    ),
    compact: size(
      cx('line-clamp-2', long ? 'text-[36px] leading-[1.12]' : 'text-[42px] leading-[1.1]'),
      'text-xl leading-tight md:text-2xl',
    ),
    // Neben dem Beweis-Streifen über einer dichten Tafel.
    strip: size(
      cx('line-clamp-3', long ? 'text-[32px] leading-[1.15]' : 'text-[38px] leading-[1.12]'),
      'text-xl leading-tight',
    ),
  }[variant];
  const small = variant === 'compact' || variant === 'strip';
  const sourceParts = [
    q.source ? t('stage.source', { source: q.source }) : null,
    q.asOf ? t('stage.asOf', { date: q.asOf }) : null,
  ].filter(Boolean);
  return (
    <Panel
      as="section"
      className={cx(
        'grid',
        variant === 'strip' ? 'content-center' : 'content-start',
        small ? size('gap-2 px-10 py-7', 'gap-1 p-4') : size('gap-6 p-12', 'gap-3 p-5'),
        className,
      )}
    >
      <h1 className={cx('font-display font-bold text-balance', prompt)}>{q.prompt}</h1>
      {!small && q.description ? (
        <p className={cx('max-w-[52ch] text-muted', size('text-[32px] leading-snug', 'text-base'))}>
          {q.description}
        </p>
      ) : null}
      {!small && q.hints.length > 0 ? (
        <ul className={cx('flex flex-wrap', size('gap-3', 'gap-2'))}>
          {q.hints.map((h) => (
            <li
              key={h}
              className={cx(
                'rounded-md bg-surface-2 font-medium',
                size('px-5 py-2 text-[28px]', 'px-3 py-1 text-sm'),
              )}
            >
              {h}
            </li>
          ))}
        </ul>
      ) : null}
      {variant === 'hero' && sourceParts.length > 0 ? (
        <p className={cx('text-muted', size('text-[24px]', 'text-xs'))}>{sourceParts.join(' · ')}</p>
      ) : null}
    </Panel>
  );
}

/** Anzahl der gesuchten Antworten – nur, wenn die Projektion sie zeigt. */
function AnswerCount({ view }: { view: PublicView }) {
  const size = useSize();
  const { t } = useTranslation();
  const count = view.question?.answerCount ?? null;
  if (!view.question) return null;
  if (count === null)
    return (
      <Panel
        className={cx('font-display font-bold text-muted', size('px-12 py-8 text-[36px]', 'p-4 text-base'))}
      >
        {t('stage.intro.countHidden')}
      </Panel>
    );
  return (
    <Panel className={cx('flex items-baseline', size('gap-5 px-12 py-8 text-[44px]', 'gap-2 p-4 text-lg'))}>
      <p className="font-display font-bold">
        <Trans
          i18nKey="stage.intro.count"
          values={{ count }}
          components={{
            num: (
              <span className={cx('lx-figure text-accent-ink', size('mr-3 text-[120px]', 'mr-1 text-5xl'))} />
            ),
          }}
        />
      </p>
    </Panel>
  );
}

export function PrepScene({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const size = useSize();
  return (
    <Panel
      as="section"
      className={cx('grid content-center justify-items-start', size('h-full gap-8 px-20', 'gap-3 p-6'))}
    >
      <p className={cx('lx-figure text-accent-ink', size('text-[160px]', 'text-5xl md:text-7xl'))}>
        {view.tiebreak
          ? t('stage.tiebreak')
          : t('stage.round', { n: view.roundNumber ?? 1, total: view.totalRounds })}
      </p>
      <h1 className={cx('font-display font-bold', size('text-[64px]', 'text-2xl'))}>
        {t('stage.prep.title')}
      </h1>
      <p className={cx('text-muted', size('text-[32px]', 'text-base'))}>{t('stage.prep.lead')}</p>
    </Panel>
  );
}

export function IntroScene({ view }: { view: PublicView }) {
  const size = useSize();
  return (
    <div className={cx('grid min-h-0 content-start', size('h-full gap-8', 'gap-3'))}>
      <QuestionPanel view={view} size="hero" />
      <AnswerCount view={view} />
    </div>
  );
}

export function ThinkingScene({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const shows = useShows();
  const size = useSize();
  const done = view.sides.filter((s) => s.thinkingDone).length;
  const total = view.sides.length;
  return (
    <div className={cx('grid min-h-0', size('h-full grid-rows-[auto_minmax(0,1fr)] gap-8', 'gap-3'))}>
      <QuestionPanel view={view} size="focus" />
      <Panel
        as="section"
        className={cx('flex items-center justify-between', size('gap-10 px-14', 'flex-wrap gap-3 p-5'))}
      >
        <div className={cx('grid', size('gap-3', 'gap-1'))}>
          <p className={cx('font-semibold text-muted', size('text-[32px]', 'text-sm'))}>
            {t('stage.thinking.title')}
          </p>
          {view.timer && shows('timer') ? (
            <StageClock view={view} className={size('text-[220px] leading-[0.9]', 'text-7xl')} />
          ) : (
            <p className={cx('font-display font-bold', size('text-[56px]', 'text-2xl'))}>
              {t('stage.noLimit')}
            </p>
          )}
        </div>
        <p
          className={cx(
            'lx-num max-w-[12em] text-right font-display font-bold',
            size('text-[44px]', 'text-lg'),
          )}
        >
          {isSolo(view)
            ? t('stage.thinking.doneCountSolo', { done, total })
            : t('stage.thinking.doneCount', { done, total })}
        </p>
      </Panel>
    </div>
  );
}

function Column({ children }: { children: ReactNode }) {
  const size = useSize();
  return <div className={cx('flex min-h-0 flex-col', size('h-full gap-8', 'gap-3'))}>{children}</div>;
}

export function BiddingScene({ view }: { view: PublicView }) {
  return (
    <Column>
      <QuestionPanel view={view} size="compact" />
      <BiddingStage view={view} />
    </Column>
  );
}

function Row({ children }: { children: ReactNode }) {
  const size = useSize();
  return (
    <div className={cx('flex min-h-0', size('flex-1 gap-8', 'flex-col gap-3 md:flex-row md:gap-5'))}>
      {children}
    </div>
  );
}

/** Dichte Tafel auf der Präsentation: Frage und Beweis-Streifen oben, darunter die Tafel über die volle Breite. */
function DenseProving({ view }: { view: PublicView }) {
  const p = view.proving;
  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      <div className="flex min-h-0 shrink-0 gap-5">
        <QuestionPanel view={view} size="strip" className="min-w-0 flex-1" />
        {p ? <ProofStrip view={view} proving={p} /> : null}
      </div>
      <StageSlots
        view={view}
        fit="full"
        className="flex-1"
        aside={p ? <VerdictLine verdict={p.lastVerdict} keyOf={verdictKey(view, p)} compact /> : null}
      />
    </div>
  );
}

export function ProvingScene({ view }: { view: PublicView }) {
  const display = useStageEnv().variant === 'display';
  if (display && isDenseBoard(view)) return <DenseProving view={view} />;
  return (
    <Column>
      <QuestionPanel view={view} size="compact" />
      <Row>
        {view.proving ? <ProofPanel view={view} proving={view.proving} /> : null}
        <StageSlots view={view} className="flex-1" />
      </Row>
    </Column>
  );
}

function OutcomePanel({ view, outcome }: { view: PublicView; outcome: Outcome }) {
  const { t } = useTranslation();
  const size = useSize();
  const ok = outcome.result === 'success';
  const side = view.sides.find((s) => s.id === outcome.sideId);
  const awards = view.sides.filter((s) => (outcome.awards[s.id] ?? 0) !== 0);
  return (
    <Panel
      as="section"
      data-testid="outcome"
      data-result={outcome.result}
      className={cx('grid content-start', size('w-[580px] shrink-0 gap-8 p-10', 'gap-4 p-5'))}
    >
      <p
        className={cx(
          'flex items-center font-display font-extrabold [&>svg]:shrink-0',
          size('gap-4 text-[72px] leading-none [&>svg]:size-[0.8em]', 'gap-2 text-4xl [&>svg]:size-[0.9em]'),
          ok ? 'text-success' : 'text-danger',
        )}
      >
        {ok ? <Check aria-hidden strokeWidth={3.5} /> : <X aria-hidden strokeWidth={3.5} />}
        {ok ? t('stage.outcome.success') : t('stage.outcome.failure')}
      </p>
      <div className={cx('grid', size('gap-2', 'gap-1'))}>
        <p className={cx('lx-num font-display font-bold', size('text-[44px]', 'text-xl'))}>
          {t('stage.outcome.line', { name: side?.name ?? '', correct: outcome.correct, bid: outcome.bid })}
        </p>
        <p className={cx('text-muted', size('text-[28px]', 'text-sm'))}>
          {t('stage.outcome.strikes', { count: outcome.strikes })} ·{' '}
          {t(`stage.outcome.reason.${outcome.reason}`)}
        </p>
      </div>
      <div className={cx('grid', size('gap-4', 'gap-2'))}>
        <p className={cx('font-semibold text-muted', size('text-[28px]', 'text-sm'))}>
          {awards.length > 0 ? t('stage.outcome.points') : t('stage.outcome.none')}
        </p>
        {awards.length > 0 ? (
          <ul className={cx('grid', size('gap-3', 'gap-1.5'))}>
            {awards.map((s) => {
              const pts = outcome.awards[s.id] ?? 0;
              return (
                <li key={s.id} className="flex items-center justify-between gap-4">
                  <SideTag
                    view={view}
                    sideId={s.id}
                    className={size('h-14 px-5 text-[30px]', 'h-8 px-3 text-sm')}
                  />
                  <span
                    className={cx(
                      'lx-figure',
                      size('text-[64px]', 'text-3xl'),
                      pts > 0 ? 'text-accent-ink' : 'text-danger',
                    )}
                  >
                    {pts > 0 ? `+${String(pts)}` : `−${String(-pts)}`}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Panel>
  );
}

export function ResolutionScene({ view }: { view: PublicView }) {
  const dense = useStageEnv().variant === 'display' && isDenseBoard(view);
  return (
    <Column>
      <QuestionPanel view={view} size="compact" />
      <Row>
        {view.outcome ? <OutcomePanel view={view} outcome={view.outcome} /> : null}
        <StageSlots view={view} className="flex-1" fit={dense ? 'part' : 'rail'} />
      </Row>
    </Column>
  );
}

export function MessageScene({ text }: { text: string }) {
  const size = useSize();
  return (
    <Panel
      as="section"
      className={cx(
        'grid place-items-center text-center font-display font-bold text-balance',
        size('h-full px-24 text-[56px]', 'p-8 text-2xl'),
      )}
    >
      {text}
    </Panel>
  );
}
