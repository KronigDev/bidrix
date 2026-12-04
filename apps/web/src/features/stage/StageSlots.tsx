import type { PublicPlayer, PublicView, RevealedAnswer, Slot } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';
import { EASE_OUT, useStageEnv } from './stageEnv.ts';

/** Dichte der Tafel auf der Leinwand: Spalten und Schriftgröße nach Anzahl der Steckplätze. */
function density(n: number): { cols: number; text: string; tab: string; dense: boolean } {
  if (n <= 5) return { cols: 1, text: 'text-[40px]', tab: 'w-24 text-[40px]', dense: false };
  if (n <= 10) return { cols: 2, text: 'text-[32px]', tab: 'w-20 text-[32px]', dense: false };
  if (n <= 18) return { cols: 3, text: 'text-[26px]', tab: 'w-16 text-[26px]', dense: true };
  return { cols: 4, text: 'text-[22px]', tab: 'w-12 text-[20px]', dense: true };
}

interface PlateProps {
  n: number;
  answer: RevealedAnswer;
  finder: PublicPlayer | undefined;
  testId: string;
  text: string;
  tab: string;
  /** Enge Tafel: Finder nur für Screenreader, damit die Antwort Platz hat. */
  dense: boolean;
}

/** Aufgedecktes Schild: weiß, mit Nummernreiter, Punkten und Finder. */
function PlateFace({ n, answer, finder, text, tab, dense }: Omit<PlateProps, 'testId'>) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  return (
    <>
      <span
        aria-hidden
        className={cx(
          'lx-num grid h-full shrink-0 place-items-center self-stretch bg-board font-display font-semibold text-board-ink',
          display ? tab : 'w-10 text-base md:w-12 md:text-lg',
        )}
      >
        {n}
      </span>
      <span
        className={cx(
          'min-w-0 flex-1 font-bold leading-tight text-ink',
          display
            ? cx(text, 'line-clamp-2 break-words hyphens-auto', dense ? 'px-3' : 'px-5')
            : 'line-clamp-2 px-3 text-base break-words hyphens-auto md:text-lg',
        )}
      >
        {answer.text}
      </span>
      <span className={cx('flex shrink-0 items-center', display ? 'gap-3 pr-5' : 'gap-2 pr-3')}>
        {finder ? (
          <>
            {display && dense ? null : (
              <Avatar seed={finder.avatarSeed} name={finder.name} size={display ? 40 : 24} />
            )}
            <span className="sr-only">{t('stage.foundBy', { name: finder.name })}</span>
          </>
        ) : null}
        {answer.points !== 0 ? (
          <span
            className={cx(
              'lx-num font-display font-semibold text-accent-ink',
              display ? 'text-[28px]' : 'text-sm md:text-base',
            )}
          >
            {t('stage.points', { points: answer.points })}
          </span>
        ) : null}
      </span>
    </>
  );
}

/**
 * „Schild klappt um“: nur Schilder, die während der Sitzung aufgedeckt werden, drehen sich um die Querachse ein
 * (340 ms, ease-out). Bei reduzierter Bewegung blendet das Schild nur ein; beim Laden Aufgedecktes steht still.
 */
function RevealedPlate(props: PlateProps & { animateIn: boolean }) {
  const { reduced, variant } = useStageEnv();
  const { animateIn, testId, ...face } = props;
  const base = cx(
    'lx-plate flex h-full items-center overflow-hidden border-white',
    variant === 'display' ? 'min-h-0' : 'min-h-12',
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
  const { variant } = useStageEnv();
  const display = variant === 'display';
  return (
    <div
      className={cx(
        'flex h-full items-center rounded-sm border-2 border-dashed border-white/70 bg-black/15',
        display ? 'min-h-0' : 'min-h-12',
      )}
    >
      <span
        aria-hidden
        className={cx(
          'lx-num grid shrink-0 place-items-center font-display font-semibold text-board-ink/90',
          display ? tab : 'w-10 text-base md:w-12 md:text-lg',
        )}
      >
        {n}
      </span>
      <span className="sr-only">{t('stage.hiddenSlot', { n })}</span>
    </div>
  );
}

function SlotItem({
  slot,
  players,
  animateIn,
  text,
  tab,
  dense,
}: {
  slot: Slot;
  players: PublicPlayer[];
  animateIn: boolean;
  text: string;
  tab: string;
  dense: boolean;
}) {
  const n = slot.rank ?? slot.index + 1;
  return (
    <li className="min-h-0">
      {slot.revealed ? (
        <RevealedPlate
          n={n}
          answer={slot.revealed}
          finder={players.find((p) => p.id === slot.revealed?.byPlayerId)}
          testId={`plate-${String(slot.index)}`}
          animateIn={animateIn}
          text={text}
          tab={tab}
          dense={dense}
        />
      ) : (
        <HiddenPlate n={n} tab={tab} />
      )}
    </li>
  );
}

/** Steckplätze der Antworttafel. Ohne Anzahl (Einstellung aus) erscheinen nur die aufgedeckten Antworten. */
export function StageSlots({ view, className }: { view: PublicView; className?: string }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const slots: Slot[] =
    view.slots ?? view.revealed.map((answer, index) => ({ index, rank: null, revealed: answer }));
  // Nur Schilder, die nach dem Laden aufgedeckt werden, klappen um.
  const [shownAtMount] = useState(() => new Set(view.revealed.map((r) => r.answerId)));
  const d = density(Math.max(slots.length, view.slots ? 0 : 5));
  const display = variant === 'display';
  const rows = Math.max(1, Math.ceil(Math.max(slots.length, 1) / d.cols));
  return (
    <ul
      aria-label={t('stage.answers')}
      className={cx(
        'grid min-h-0',
        display ? 'grid-flow-col gap-x-6 gap-y-3' : 'gap-2 sm:grid-cols-2 md:gap-3',
        className,
      )}
      style={
        display
          ? {
              gridTemplateColumns: `repeat(${String(d.cols)}, minmax(0, 1fr))`,
              // Ohne feste Anzahl wachsen die Schilder nicht über die halbe Höhe.
              gridTemplateRows: view.slots
                ? `repeat(${String(rows)}, minmax(0, 1fr))`
                : `repeat(${String(rows)}, minmax(0, 112px))`,
            }
          : undefined
      }
    >
      {slots.map((s) => (
        <SlotItem
          key={s.index}
          slot={s}
          players={view.players}
          animateIn={s.revealed !== null && !shownAtMount.has(s.revealed.answerId)}
          text={d.text}
          tab={d.tab}
          dense={d.dense}
        />
      ))}
    </ul>
  );
}
