import type { PublicView, RevealedAnswer, Slot } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { Panel } from './StageBoard.tsx';
import { EASE_OUT, useSize, useStageEnv } from './stageEnv.ts';
import { sideById } from './stageView.ts';

/** Dichte auf der Leinwand: Spalten und Schriftgröße nach Anzahl der Plätze. */
function density(n: number): { cols: number; text: string; tab: string; tag: boolean } {
  if (n <= 6) return { cols: 1, text: 'text-[36px]', tab: 'w-20 text-[34px]', tag: true };
  if (n <= 12) return { cols: 2, text: 'text-[30px]', tab: 'w-16 text-[28px]', tag: false };
  if (n <= 21) return { cols: 3, text: 'text-[26px]', tab: 'w-14 text-[24px]', tag: false };
  return { cols: 4, text: 'text-[22px]', tab: 'w-12 text-[20px]', tag: false };
}

interface FaceProps {
  n: number;
  answer: RevealedAnswer;
  view: PublicView;
  text: string;
  tab: string;
  tag: boolean;
}

/** Aufgedecktes Schild: Papier mit Tinte (der hellste Punkt der Bühne), Nummernreiter in Orange, Seite. */
function PlateFace({ n, answer, view, text, tab, tag }: FaceProps) {
  const { t } = useTranslation();
  const size = useSize();
  const side = sideById(view, answer.bySideId);
  return (
    <>
      <span
        aria-hidden
        className={cx(
          'lx-num grid shrink-0 place-items-center self-stretch bg-board font-display font-bold text-board-ink',
          size(tab, 'w-10 text-base md:w-12 md:text-lg'),
        )}
      >
        {n}
      </span>
      <span
        className={cx(
          'line-clamp-2 min-w-0 flex-1 font-bold leading-tight break-words hyphens-auto',
          size(cx(text, 'px-5'), 'px-3 text-base md:text-lg'),
        )}
      >
        {answer.text}
      </span>
      {side ? (
        <span
          data-team={side.color}
          className={cx(
            'flex shrink-0 items-center font-semibold',
            size('gap-2.5 pr-5 text-[24px]', 'gap-1.5 pr-3 text-xs'),
          )}
        >
          <span
            aria-hidden
            className={cx('shrink-0 rounded-full bg-team ring-1 ring-black/25', size('size-5', 'size-3'))}
          />
          <span aria-hidden className={cx('max-w-[9em] truncate', !tag && 'hidden')}>
            {side.name}
          </span>
          <span className="sr-only">{t('stage.foundBy', { name: side.name })}</span>
        </span>
      ) : (
        <span className="sr-only">{t('stage.byHost')}</span>
      )}
    </>
  );
}

/**
 * „Schild klappt um“: nur Schilder, die während der Sitzung aufgedeckt werden, drehen sich um die Querachse ein
 * (340 ms, ease-out). Bei reduzierter Bewegung blendet das Schild nur ein; beim Laden Aufgedecktes steht still.
 */
function RevealedPlate(props: FaceProps & { animateIn: boolean; testId: string }) {
  const { reduced } = useStageEnv();
  const size = useSize();
  const { animateIn, testId, ...face } = props;
  const base = cx(
    'flex h-full items-center overflow-hidden rounded-sm bg-[#FBF7F2] text-[#14110F]',
    size('min-h-0', 'min-h-12'),
  );
  if (!animateIn)
    return (
      <div data-testid={testId} data-reveal="none" className={base}>
        <PlateFace {...face} />
      </div>
    );
  return (
    <motion.div
      data-testid={testId}
      data-reveal={reduced ? 'fade' : 'flip'}
      className={base}
      initial={reduced ? { opacity: 0 } : { opacity: 0, rotateX: -90 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, rotateX: 0 }}
      transition={
        reduced
          ? { duration: 0.18, ease: 'linear' }
          : { rotateX: { duration: 0.34, ease: EASE_OUT }, opacity: { duration: 0.12, ease: 'linear' } }
      }
      style={reduced ? undefined : { transformPerspective: 900 }}
    >
      <PlateFace {...face} />
    </motion.div>
  );
}

function HiddenPlate({ n, tab }: { n: number; tab: string }) {
  const { t } = useTranslation();
  const size = useSize();
  return (
    <div
      className={cx(
        'lx-state-pending flex h-full items-center rounded-sm border-2',
        size('min-h-0', 'min-h-12'),
      )}
    >
      <span
        aria-hidden
        className={cx(
          'lx-num grid shrink-0 place-items-center font-display font-bold text-muted',
          size(tab, 'w-10 text-base md:w-12 md:text-lg'),
        )}
      >
        {n}
      </span>
      <span className="sr-only">{t('stage.hiddenSlot', { n })}</span>
    </div>
  );
}

/**
 * Antworttafel: aufgedeckte Lösungen und (bei sichtbarer Anzahl) verdeckte Plätze. Ohne Anzahl erscheinen nur die
 * aufgedeckten Antworten – kein „x von N“, keine leeren Plätze.
 */
export function StageSlots({ view, className }: { view: PublicView; className?: string }) {
  const { t } = useTranslation();
  const size = useSize();
  const display = useStageEnv().variant === 'display';
  const slots: Slot[] =
    view.slots ?? view.revealed.map((answer, index) => ({ index, rank: null, revealed: answer }));
  const [shownAtMount] = useState(() => new Set(view.revealed.map((r) => r.answerId)));
  const total = view.slots ? view.slots.length : null;
  const d = density(total ?? Math.max(6, slots.length));
  const rows = Math.max(1, Math.ceil(Math.max(slots.length, 1) / d.cols));
  const count = view.revealed.length;
  return (
    <Panel as="section" className={cx('flex min-h-0 flex-col', size('gap-5 p-8', 'gap-3 p-4'), className)}>
      <p className={cx('lx-num font-semibold text-muted', size('text-[28px]', 'text-sm md:text-base'))}>
        {total !== null
          ? t('stage.revealedCount', { revealed: count, total })
          : count === 0
            ? t('stage.noneYet')
            : t('stage.revealedOnly', { count })}
      </p>
      <ul
        aria-label={t('stage.answers')}
        className={cx(
          'grid min-h-0',
          size(
            'flex-1 grid-flow-col gap-x-4 gap-y-3',
            slots.length > 6 ? 'grid-cols-2 gap-2' : 'gap-2 sm:grid-cols-2',
          ),
        )}
        style={
          display
            ? {
                gridTemplateColumns: `repeat(${String(d.cols)}, minmax(0, 1fr))`,
                // Ohne feste Anzahl wachsen die Schilder nicht über eine Zeilenhöhe hinaus.
                gridTemplateRows: view.slots
                  ? `repeat(${String(rows)}, minmax(0, 1fr))`
                  : `repeat(${String(Math.max(rows, 6))}, minmax(0, 96px))`,
              }
            : undefined
        }
      >
        {slots.map((s) => {
          const n = s.rank ?? s.index + 1;
          return (
            <li key={s.index} className="min-h-0">
              {s.revealed ? (
                <RevealedPlate
                  n={n}
                  answer={s.revealed}
                  view={view}
                  testId={`plate-${String(s.index)}`}
                  animateIn={!shownAtMount.has(s.revealed.answerId)}
                  text={d.text}
                  tab={d.tab}
                  tag={display ? d.tag : slots.length <= 6}
                />
              ) : (
                <HiddenPlate n={n} tab={d.tab} />
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
