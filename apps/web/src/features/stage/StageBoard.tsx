import type { PublicView } from '@bidrix/game-engine';
import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx, Timer } from '../../ui/index.ts';
import { useShows, useSize, useStageEnv } from './stageEnv.ts';
import { sceneOf } from './stageView.ts';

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

/**
 * Deckendes Paneel der Bühne. Alles Sichtbare liegt auf Paneelen, damit im transparenten OBS-Modus nichts frei
 * über dem Video schwebt.
 */
export function Panel({
  children,
  className,
  as: Tag = 'div',
  ...rest
}: HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'section' | 'aside' | 'header';
  'data-testid'?: string;
  'data-result'?: string;
}) {
  return (
    <Tag {...rest} className={cx('lx-stage-panel min-w-0', className)}>
      {children}
    </Tag>
  );
}

/**
 * Bezeichnung vorn, Name dahinter („Am Zug: Füchse“). Die Bezeichnung schrumpft und bricht nie; nur der Name wird
 * gekürzt – einzeilig, oder mit `clamp` nach zwei Zeilen Fließtext. Namen sind Nutzereingaben und laufen deshalb
 * nicht durch `Trans`.
 */
export function LabeledName({
  label,
  name,
  clamp,
  className,
}: {
  label: string;
  name: string;
  clamp?: 2 | 3;
  className?: string;
}) {
  if (clamp)
    return (
      <span className={cx(clamp === 3 ? 'line-clamp-3' : 'line-clamp-2', 'min-w-0 break-words', className)}>
        <span className="whitespace-nowrap">{label}</span> <span>{name}</span>
      </span>
    );
  return (
    <span className={cx('flex min-w-0 items-baseline gap-[0.3em]', className)}>
      <span className="shrink-0 whitespace-nowrap">{label}</span>{' '}
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

/** Rahmen der Bühne: Titel-sichere Ränder (≈ 5 % – Overscan alter Fernseher) auf der Leinwand. */
export function StageFrame({ children }: { children: ReactNode }) {
  const size = useSize();
  return (
    <div
      data-testid="stage-frame"
      className={size(
        'absolute inset-0 flex flex-col gap-8 px-24 py-[60px]',
        'mx-auto flex min-h-dvh w-full max-w-[1200px] flex-col gap-3 p-3 md:gap-5 md:p-6',
      )}
    >
      {children}
    </div>
  );
}

function Plate({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const size = useSize();
  return (
    <div
      data-testid={testId}
      className={cx(
        'lx-stage-panel flex shrink-0 items-center',
        size('h-20 gap-4 px-7 text-[30px]', 'h-11 gap-2 px-3 text-sm md:h-12 md:text-base'),
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Restzeit der Phase als großes Schild; `null` ohne Timer. */
export function StageClock({ view, className }: { view: PublicView; className?: string }) {
  const { t } = useTranslation();
  const { serverOffsetMs } = useStageEnv();
  if (!view.timer) return null;
  return (
    <Timer
      timer={view.timer}
      serverOffsetMs={serverOffsetMs}
      label={t('stage.timer')}
      announce={(n) => t('stage.secondsLeft', { count: n })}
      className={className}
    />
  );
}

/**
 * Kopfzeile aus einzelnen Schildern: Logo, Runde (Stechen, Wiederholung), Kategorie, rechts die Zeit. In der
 * Bedenkzeit steht die Uhr groß in der Szene, hier nicht doppelt.
 */
export function StageHeader({ view, roomName }: { view: PublicView | null; roomName: string | null }) {
  const { t } = useTranslation();
  const shows = useShows();
  const size = useSize();
  const scene = view ? sceneOf(view) : null;
  // In der Vorbereitung steht die Runde groß in der Szene – hier dann der Raumname.
  const inRound =
    view !== null &&
    view.roundNumber !== null &&
    scene !== 'lobby' &&
    scene !== 'finished' &&
    scene !== 'prep';
  const category = view?.question && scene !== 'standings' ? view.question.category : null;
  // In der Bedenkzeit steht die Uhr groß in der Szene; nach dem Beweis läuft keine Zeit mehr.
  const clock = view?.timer && shows('timer') && scene !== 'thinking' && scene !== 'resolution';
  return (
    <header className={cx('flex items-center', size('gap-4', 'flex-wrap gap-2'))}>
      {shows('branding') ? (
        <Plate className={size('px-8', 'px-3')}>
          <img
            data-testid="stage-branding"
            src="/brand/logo-dark.svg"
            alt="Bidrix"
            className={size('h-10 w-auto', 'h-6 w-auto md:h-7')}
          />
        </Plate>
      ) : null}
      {inRound ? (
        <Plate testId="stage-round" className="font-display font-semibold">
          <span className="lx-num whitespace-nowrap">
            {view.tiebreak
              ? t('stage.tiebreak')
              : t('stage.round', { n: view.roundNumber, total: view.totalRounds })}
          </span>
          {view.roundRepeat > 0 ? (
            <span
              className={cx(
                'rounded-full border-2 border-accent-ink font-sans font-semibold text-accent-ink',
                size('px-4 py-0.5 text-[24px]', 'px-2 text-xs'),
              )}
            >
              {t('stage.repeat')}
            </span>
          ) : null}
        </Plate>
      ) : roomName && scene !== 'lobby' ? (
        <Plate className="min-w-0 font-semibold">
          <span className="truncate">{roomName}</span>
        </Plate>
      ) : null}
      {category ? (
        <Plate className="min-w-0 font-semibold text-muted">
          <span className="truncate">{category}</span>
        </Plate>
      ) : null}
      {clock ? (
        <Plate className={cx('ml-auto justify-center', size('min-w-[220px]', 'min-w-[84px]'))}>
          <StageClock view={view} className={size('text-[52px] leading-none', 'text-xl')} />
        </Plate>
      ) : null}
    </header>
  );
}
