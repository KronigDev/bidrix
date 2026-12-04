import type { PublicSide, PublicView } from '@bidrix/game-engine';
import { Check, Gavel, Hourglass, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { cx } from '../../ui/index.ts';
import { Panel } from './StageBoard.tsx';
import { RollingNumber } from './RollingNumber.tsx';
import { useShows, useSize } from './stageEnv.ts';
import { isSolo, sceneOf } from './stageView.ts';

type Mark = { tone: 'turn' | 'high' | 'muted' | 'done' | 'proving'; icon: ReactNode; text: string } | null;

/** Zeilenhöhe auf der Leinwand nach Seitenzahl – die Schiene bleibt ohne Scrollen lesbar. */
function rowSize(n: number) {
  if (n <= 4)
    return { row: 'min-h-[132px] py-5', name: 'text-[36px]', mark: 'text-[28px]', score: 'text-[64px]' };
  if (n <= 6)
    return { row: 'min-h-[104px] py-3', name: 'text-[32px]', mark: 'text-[26px]', score: 'text-[52px]' };
  if (n <= 9)
    return { row: 'min-h-[80px] py-2', name: 'text-[28px]', mark: 'text-[24px]', score: 'text-[42px]' };
  return { row: 'min-h-[60px] py-1', name: 'text-[24px]', mark: 'text-[22px]', score: 'text-[34px]' };
}

function markOf(view: PublicView, side: PublicSide, t: TFunction): Mark {
  const scene = sceneOf(view);
  const b = view.bidding;
  if (scene === 'thinking')
    return side.thinkingDone
      ? { tone: 'done', icon: <Check strokeWidth={2.5} />, text: t('stage.side.done') }
      : { tone: 'muted', icon: <Hourglass strokeWidth={1.75} />, text: t('stage.side.thinking') };
  if (scene === 'bidding' && b) {
    if (side.isTurn) return { tone: 'turn', icon: <Gavel strokeWidth={2} />, text: t('stage.side.turn') };
    if (side.isBidder && b.highBid !== null)
      return {
        tone: 'high',
        icon: <Trophy strokeWidth={1.75} />,
        text: t('stage.side.high', { bid: b.highBid }),
      };
    if (side.passed) return { tone: 'muted', icon: null, text: t('stage.side.passed') };
  }
  if ((scene === 'proving' || scene === 'resolution') && view.proving?.sideId === side.id)
    return { tone: 'proving', icon: null, text: t('stage.side.proving', { bid: view.proving.target }) };
  return null;
}

const MARK_TONE: Record<NonNullable<Mark>['tone'], string> = {
  turn: 'text-accent-ink font-semibold',
  high: 'text-ink font-semibold',
  muted: 'text-muted',
  done: 'text-success font-semibold',
  proving: 'text-accent-ink font-semibold',
};

/**
 * Schiene mit allen Seiten: Farbe + Name, Zustand (am Zug, Höchstgebot, gepasst, fertig, beweist) und Punkte.
 * Zustände tragen Form: am Zug = dicker oranger Rahmen + Hammer, gepasst = gestrichelt, fertig = Haken.
 */
export function StageSides({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const shows = useShows();
  const size = useSize();
  const s = rowSize(view.sides.length);
  const solo = isSolo(view);
  const label = solo ? t('stage.sides.solo') : t('stage.sides.teams');
  const scene = sceneOf(view);
  return (
    <Panel
      as="aside"
      className={size('grid min-h-0 content-start self-start overflow-hidden p-4', 'self-start p-2 md:p-3')}
    >
      <ul aria-label={label} className={cx('grid', size('gap-2', 'gap-1.5'))}>
        {view.sides.map((side) => {
          const mark = markOf(view, side, t);
          const current =
            (scene === 'bidding' && side.isTurn) ||
            ((scene === 'proving' || scene === 'resolution') && view.proving?.sideId === side.id);
          const passed = scene === 'bidding' && side.passed;
          return (
            <li
              key={side.id}
              data-team={side.color}
              aria-current={current ? 'true' : undefined}
              className={cx(
                'flex items-center rounded-md border-2 transition-[border-color,background-color] duration-(--lx-dur-fast) ease-out',
                size(cx(s.row, 'gap-5 px-5'), 'min-h-14 gap-3 px-3 py-1.5'),
                current
                  ? 'border-accent-ink bg-accent-soft'
                  : passed
                    ? 'lx-state-pending'
                    : 'border-transparent bg-surface-2',
              )}
            >
              <span
                aria-hidden
                className={cx(
                  'shrink-0 rounded-full bg-team',
                  size('size-6', 'size-3.5'),
                  passed && 'opacity-50',
                )}
              />
              <span className="grid min-w-0 flex-1 leading-tight">
                <span
                  className={cx(
                    'truncate font-display font-bold',
                    size(s.name, 'text-base md:text-lg'),
                    passed && 'text-muted',
                  )}
                >
                  {side.name}
                </span>
                {mark ? (
                  <span
                    className={cx(
                      'lx-swap-in flex items-center gap-[0.35em] [&>svg]:size-[1em] [&>svg]:shrink-0',
                      size(s.mark, 'text-xs md:text-sm'),
                      MARK_TONE[mark.tone],
                    )}
                  >
                    {mark.icon}
                    {mark.text}
                  </span>
                ) : null}
              </span>
              {shows('scores') ? (
                <RollingNumber
                  testId={`score-${side.id}`}
                  value={side.score}
                  className={cx('lx-figure', size(s.score, 'text-2xl md:text-3xl'))}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
