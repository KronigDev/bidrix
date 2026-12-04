import type { PublicView, RevealedAnswer, Slot } from '@bidrix/game-engine';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { Panel } from './StageBoard.tsx';
import { EASE_OUT, useSize, useStageEnv } from './stageEnv.ts';
import { DENSE_FROM, SLOT_CAPACITY, sideById } from './stageView.ts';

/** Wie die Tafel auf der Leinwand Platz hat: neben der Seitenleiste, dicht neben einem Paneel, dicht über volle Breite. */
export type SlotsFit = 'rail' | 'part' | 'full';

interface Density {
  cols: number;
  text: string;
  tab: string;
  /** Seitenname am Schild (nur bei wenigen Plätzen). */
  tag: boolean;
  /** Farbpunkt der Seite am Schild. */
  dot: boolean;
  /** Einzeilig gekürzt statt zweizeilig. */
  single: boolean;
}

/**
 * Dichte auf der Leinwand: Spalten und Schriftgröße nach Anzahl der Plätze. Schrift bleibt ≥ 24 px; dichte Tafeln
 * sind einzeilig, über 24 Plätzen ohne Farbpunkt (die Seite steht im Beweis-Paneel).
 */
function density(n: number, fit: SlotsFit): Density {
  if (fit === 'rail' || n < DENSE_FROM) {
    if (n <= 6)
      return { cols: 1, text: 'text-[36px]', tab: 'w-20 text-[34px]', tag: true, dot: true, single: false };
    return { cols: 2, text: 'text-[30px]', tab: 'w-16 text-[28px]', tag: false, dot: true, single: false };
  }
  const full = fit === 'full';
  if (n <= 24)
    return {
      cols: full ? 3 : 2,
      text: 'text-[28px]',
      tab: 'w-16 text-[26px]',
      tag: false,
      dot: true,
      single: true,
    };
  if (n <= 40)
    return {
      cols: full ? 4 : 3,
      text: 'text-[26px]',
      tab: 'w-14 text-[24px]',
      tag: false,
      dot: false,
      single: true,
    };
  return {
    cols: full ? 5 : 4,
    text: 'text-[24px]',
    tab: 'w-14 text-[24px]',
    tag: false,
    dot: false,
    single: true,
  };
}

interface FaceProps {
  /** Platznummer; `null`, wenn die Anzahl verdeckt ist (dann ohne Nummernreiter). */
  n: number | null;
  answer: RevealedAnswer;
  view: PublicView;
  d: Density;
}

/** Aufgedecktes Schild: Papier mit Tinte (der hellste Punkt der Bühne), Nummernreiter in Orange, Seite. */
function PlateFace({ n, answer, view, d }: FaceProps) {
  const { t } = useTranslation();
  const size = useSize();
  const side = sideById(view, answer.bySideId);
  return (
    <>
      {n !== null ? (
        <span
          aria-hidden
          data-testid="plate-tab"
          className={cx(
            'lx-num grid shrink-0 place-items-center self-stretch bg-board font-display font-bold text-board-ink',
            size(d.tab, 'w-10 text-base md:w-12 md:text-lg'),
          )}
        >
          {n}
        </span>
      ) : null}
      <span
        className={cx(
          'min-w-0 flex-1 font-bold',
          d.single ? 'truncate' : 'line-clamp-2 leading-tight break-words hyphens-auto',
          size(cx(d.text, d.single ? 'px-4' : 'px-5'), 'px-3 text-base md:text-lg'),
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
          {d.dot ? (
            <span
              aria-hidden
              data-testid="plate-dot"
              className={cx('shrink-0 rounded-full bg-team ring-1 ring-black/25', size('size-5', 'size-3'))}
            />
          ) : null}
          {d.tag ? (
            <span aria-hidden className="max-w-[9em] truncate">
              {side.name}
            </span>
          ) : null}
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
 * aufgedeckten Antworten – kein „x von N“, keine leeren Plätze, keine Nummern. Mehr als `SLOT_CAPACITY` Plätze passen
 * nicht lesbar auf die Leinwand: dann zeigt die Präsentation nur die aufgedeckten (die zuletzt gefundenen, falls
 * auch die nicht passen) und nennt den Rest als Zahl.
 */
export function StageSlots({
  view,
  className,
  fit = 'rail',
  aside,
}: {
  view: PublicView;
  className?: string;
  fit?: SlotsFit;
  /** Rechts in der Kopfzeile (dichte Tafel: das letzte Urteil). */
  aside?: ReactNode;
}) {
  const { t } = useTranslation();
  const size = useSize();
  const display = useStageEnv().variant === 'display';
  const [shownAtMount] = useState(() => new Set(view.revealed.map((r) => r.answerId)));
  const total = view.slots ? view.slots.length : null;
  const all: Slot[] =
    view.slots ?? view.revealed.map((answer, index) => ({ index, rank: null, revealed: answer }));
  // Nur aufgedeckte, wenn die Anzahl verdeckt ist oder die Tafel auf der Leinwand nicht lesbar passt.
  const overflow = display && all.length > SLOT_CAPACITY;
  // Zuschauer am Telefon: lange Tafeln würden zu einer endlosen Liste leerer Plätze – nur Aufgedecktes + „noch N offen“.
  const collapsed = !display && total !== null && all.length >= DENSE_FROM;
  const revealedOnly = total === null || overflow || collapsed;
  let slots = overflow || collapsed ? all.filter((s) => s.revealed) : all;
  const hiddenLeft = collapsed ? all.length - slots.length : 0;
  let more = 0;
  if (overflow && slots.length > SLOT_CAPACITY) {
    const order = new Map(view.revealed.map((r, i) => [r.answerId, i]));
    const keep = new Set(
      [...slots]
        .sort(
          (a, b) =>
            (order.get(a.revealed?.answerId ?? '') ?? 0) - (order.get(b.revealed?.answerId ?? '') ?? 0),
        )
        .slice(-(SLOT_CAPACITY - 1))
        .map((s) => s.index),
    );
    more = slots.length - keep.size;
    slots = slots.filter((s) => keep.has(s.index));
  }
  const n = total ?? Math.max(6, slots.length);
  const d: Density = display
    ? density(Math.min(n, SLOT_CAPACITY), fit)
    : // Zuschauer (schmal): viele Plätze einspaltig und einzeilig statt zerhackter Silbentrennung.
      { ...density(n, 'rail'), tag: all.length <= 6, dot: true, single: all.length >= DENSE_FROM };
  const cells = revealedOnly ? Math.max(slots.length + (more > 0 ? 1 : 0), 1) : slots.length;
  const rows = Math.max(1, Math.ceil(cells / d.cols));
  // Ohne feste Anzahl wachsen die Schilder nicht über die Zeilenhöhe der vollen Tafel hinaus.
  const capRows = Math.ceil(Math.min(n, SLOT_CAPACITY) / d.cols);
  const count = view.revealed.length;
  return (
    <Panel
      as="section"
      data-fit={display ? fit : undefined}
      className={cx(
        'flex min-h-0 flex-col',
        size(fit === 'rail' ? 'gap-5 p-8' : 'gap-4 px-8 py-6', 'gap-3 p-4'),
        className,
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-6">
        <p
          className={cx(
            'lx-num shrink-0 font-semibold text-muted',
            size('text-[28px]', 'text-sm md:text-base'),
          )}
        >
          {total !== null
            ? t('stage.revealedCount', { revealed: count, total })
            : count === 0
              ? t('stage.noneYet')
              : t('stage.revealedOnly', { count })}
        </p>
        {aside}
      </div>
      <ul
        aria-label={t('stage.answers')}
        className={cx(
          'grid min-h-0',
          size(
            cx('flex-1 grid-flow-col', d.single ? 'gap-x-3 gap-y-2' : 'gap-x-4 gap-y-3'),
            all.length >= DENSE_FROM
              ? 'gap-1.5 sm:grid-cols-2'
              : slots.length > 6
                ? 'grid-cols-2 gap-2'
                : 'gap-2 sm:grid-cols-2',
          ),
        )}
        style={
          display
            ? {
                gridTemplateColumns: `repeat(${String(d.cols)}, minmax(0, 1fr))`,
                gridTemplateRows: revealedOnly
                  ? fit === 'rail'
                    ? `repeat(${String(Math.max(rows, 6))}, minmax(0, 96px))`
                    : `repeat(${String(Math.max(rows, capRows))}, minmax(0, 1fr))`
                  : `repeat(${String(rows)}, minmax(0, 1fr))`,
              }
            : undefined
        }
      >
        {slots.map((s) => {
          const num = total === null ? null : (s.rank ?? s.index + 1);
          return (
            <li key={s.index} className="min-h-0">
              {s.revealed ? (
                <RevealedPlate
                  n={num}
                  answer={s.revealed}
                  view={view}
                  testId={`plate-${String(s.index)}`}
                  animateIn={!shownAtMount.has(s.revealed.answerId)}
                  d={d}
                />
              ) : (
                <HiddenPlate n={num ?? s.index + 1} tab={d.tab} />
              )}
            </li>
          );
        })}
        {hiddenLeft > 0 ? (
          <li
            data-testid="hidden-left"
            className="lx-state-pending lx-num flex min-h-12 items-center rounded-sm border-2 px-3 text-sm font-semibold text-muted"
          >
            {t('stage.hiddenLeft', { count: hiddenLeft })}
          </li>
        ) : null}
        {more > 0 ? (
          <li
            className={cx(
              'lx-num flex items-center rounded-sm font-semibold text-muted',
              size(cx(d.text, 'px-4'), 'px-3 text-sm'),
            )}
          >
            {t('stage.moreRevealed', { count: more })}
          </li>
        ) : null}
      </ul>
    </Panel>
  );
}
