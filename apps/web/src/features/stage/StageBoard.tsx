import type { PublicView } from '@bidrix/game-engine';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { useShows, useStageEnv } from './stageEnv.ts';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/**
 * 16:9-Leinwand mit 1920×1080 logischen Pixeln, per transform: scale() in den Container eingepasst.
 * Inline-Styles entstehen zur Laufzeit über CSSOM und sind mit `style-src 'self'` vereinbar.
 */
export function StageCanvas({ zoom, children }: { zoom: number; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || window.innerWidth;
      const h = el.clientHeight || window.innerHeight;
      setFit(Math.min(w / STAGE_W, h / STAGE_H));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => {
        window.removeEventListener('resize', measure);
      };
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={outer} className="fixed inset-0 overflow-hidden">
      <div
        data-testid="stage-canvas"
        className="absolute top-1/2 left-1/2 origin-center"
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transform: `translate(-50%, -50%) scale(${String(fit * zoom)})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** Logo auf der Tafel in Gebotsorange: Marke und Wortmarke in Tinte (BRAND.md, logo-on-brand.svg, 5,2:1). */
function BoardLogo({ className }: { className: string }) {
  return (
    <span data-testid="stage-branding" className={cx('inline-flex', className)}>
      <img src="/brand/logo-on-brand.svg" alt="Bidrix" className="h-full w-auto" />
    </span>
  );
}

export function StageHeader({ view, roomName }: { view: PublicView | null; roomName: string | null }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const shows = useShows();
  const display = variant === 'display';
  const phase = view?.phase === 'paused' ? view.pausedFrom : view?.phase;
  const inRound = view?.roundNumber != null && phase !== 'lobby' && phase !== 'finished';
  const inQuestion =
    phase !== undefined &&
    phase !== null &&
    !['lobby', 'round_prep', 'standings', 'finished', 'aborted'].includes(phase);
  const category = inQuestion ? view?.question?.category : null;
  return (
    <header className={cx('flex items-center', display ? 'h-[64px] gap-8' : 'flex-wrap gap-x-4 gap-y-2')}>
      {shows('branding') ? <BoardLogo className={display ? 'h-[44px]' : 'h-7 md:h-8'} /> : null}
      {roomName && phase !== 'lobby' ? (
        <p
          className={cx(
            'min-w-0 truncate font-semibold text-board-muted',
            display ? 'text-[26px]' : 'text-sm md:text-base',
          )}
        >
          {roomName}
        </p>
      ) : null}
      <div className={cx('ml-auto flex items-center', display ? 'gap-4' : 'gap-2')}>
        {category ? (
          <span
            className={cx(
              'lx-plate inline-flex items-center border-white font-semibold text-ink',
              display ? 'h-[52px] px-5 text-[24px]' : 'h-8 px-3 text-sm',
            )}
          >
            {category}
          </span>
        ) : null}
        {inRound ? (
          <span
            className={cx(
              'lx-num font-display font-semibold whitespace-nowrap',
              display ? 'text-[26px]' : 'text-sm md:text-base',
            )}
          >
            {view.tiebreak
              ? t('stage.tiebreak')
              : t('stage.round', { n: view.roundNumber, total: view.totalRounds })}
          </span>
        ) : null}
      </div>
    </header>
  );
}

/** Die Tafel in Gebotsorange: deckend, auch im transparenten OBS-Modus. */
export function StageBoard({ children }: { children: ReactNode }) {
  const { variant } = useStageEnv();
  const display = variant === 'display';
  return (
    <div
      data-testid="stage-board"
      className={cx(
        'lx-board flex flex-col overflow-hidden bg-board text-board-ink',
        display
          ? // Randlos für OBS; Innenabstand hält die Titel-sichere Zone (≈ 5 %).
            'absolute inset-0 gap-10 px-24 pt-14 pb-16'
          : cx(
              'relative min-h-[calc(100dvh-1.5rem)] gap-5 rounded-lg p-4 md:gap-8 md:p-8',
              'shadow-[inset_0_1px_0_rgb(255_255_255/0.28),inset_0_0_0_1px_rgb(20_17_15/0.08)]',
            ),
      )}
    >
      {children}
    </div>
  );
}
