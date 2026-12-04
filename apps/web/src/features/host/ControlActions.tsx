import type { HostView } from '@bidrix/game-engine';
import type { TFunction } from 'i18next';
import { Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, cx, Kbd, Timer } from '../../ui/index.ts';
import { shownPhase, type ControlAction } from './actions.ts';

interface Props {
  actions: ControlAction[];
  isBusy: (a: ControlAction) => boolean;
  onRun: (a: ControlAction) => void;
}

/** Sichtbares Label einer Aktion, mit Zusatz („Rückgängig: Gebot 3 (Team 1)“). */
export function actionLabel(t: TFunction, a: ControlAction): string {
  const base = t(a.labelKey, a.labelArgs ?? {});
  return a.detail ? `${base}: ${t(a.detail.key, a.detail.args)}` : base;
}

export function ActionButton({
  a,
  isBusy,
  onRun,
  size = 'sm',
  className,
}: { a: ControlAction; size?: 'sm' | 'md' | 'lg'; className?: string } & Omit<Props, 'actions'>) {
  const { t } = useTranslation();
  const label = actionLabel(t, a);
  return (
    <Button
      variant={a.tone === 'primary' ? 'primary' : 'secondary'}
      size={size}
      disabled={a.disabled}
      busy={isBusy(a)}
      onClick={() => {
        onRun(a);
      }}
      title={label}
      className={cx('min-w-0 justify-between', a.tone === 'danger' && 'text-danger', className)}
      aria-keyshortcuts={a.shortcut}
    >
      <span className={cx('min-w-0 truncate', a.shortcut && 'flex-1 text-left')}>{label}</span>
      {a.shortcut ? (
        <span aria-hidden className="hidden shrink-0 lg:inline-flex">
          <Kbd>{a.shortcut}</Kbd>
        </span>
      ) : null}
    </Button>
  );
}

/** Restzeit der laufenden Phase. Pause friert die Anzeige ein (Restzeit aus dem Zustand, kein Ticken). */
export function TimerPanel({ view, serverOffsetMs }: { view: HostView; serverOffsetMs: number }) {
  const { t } = useTranslation();
  const timer = view.timer;
  const phase = shownPhase(view);
  const timed = phase === 'thinking' || phase === 'bidding' || phase === 'proving';
  if (!timed) return null;
  const state = !timer
    ? 'none'
    : view.phase === 'paused'
      ? 'paused'
      : timer.durationMs === null
        ? 'unlimited'
        : timer.expired
          ? 'expired'
          : timer.running
            ? 'running'
            : 'stopped';
  return (
    <section aria-labelledby="ctl-timer-h" className="lx-plate grid gap-1 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="ctl-timer-h" className="text-xs font-semibold text-muted">
          {t(`control.timerKind.${timer?.kind ?? 'none'}`)}
        </h2>
        <span
          data-timer-state={state}
          className={cx(
            'text-xs font-semibold',
            state === 'paused' || state === 'stopped' ? 'text-warning' : 'text-muted',
            state === 'expired' && 'text-danger',
          )}
        >
          {t(`control.timerState.${state}`)}
        </span>
      </div>
      {timer && timer.durationMs !== null ? (
        <Timer
          timer={timer}
          serverOffsetMs={serverOffsetMs}
          label={t('control.remaining')}
          announce={(n) => t('control.secondsLeft', { count: n })}
          className="text-[2.75rem] leading-none"
        />
      ) : (
        <span className="lx-num font-display text-[2.75rem] leading-none font-bold text-faint" aria-hidden>
          ∞
        </span>
      )}
    </section>
  );
}

export function ControlActions({ actions, isBusy, onRun, undoHint }: Props & { undoHint: string | null }) {
  const { t } = useTranslation();
  const primary = actions.find((a) => a.primary && !a.inDesk);
  const flow = actions.filter((a) => a.group === 'flow' && !a.primary && !a.inDesk);
  const timer = actions.filter((a) => a.group === 'timer');
  const game = actions.filter((a) => a.group === 'game');
  const undo = actions.find((a) => a.group === 'undo');
  const props = { isBusy, onRun };
  return (
    <section aria-labelledby="ctl-actions-h" className="grid content-start gap-2.5">
      <h2 id="ctl-actions-h" className="sr-only">
        {t('control.actions')}
      </h2>
      {timer.length ? (
        <div role="group" aria-label={t('control.timer')} className="grid grid-cols-3 gap-1.5">
          {timer.map((a) => (
            <ActionButton
              key={a.id}
              a={a}
              {...props}
              className={cx(
                'px-2',
                a.id === 'timer.pause' || a.id === 'timer.resume' ? 'col-span-3' : 'justify-center',
              )}
            />
          ))}
        </div>
      ) : null}
      {primary ? <ActionButton a={primary} size="lg" className="w-full" {...props} /> : null}
      {flow.length ? (
        <div className="grid gap-1.5">
          {flow.map((a) => (
            <ActionButton key={a.id} a={a} {...props} />
          ))}
        </div>
      ) : null}
      {undo ? (
        <div className="grid gap-1.5 border-t border-line pt-2.5">
          <Button
            size="sm"
            disabled={undo.disabled}
            busy={isBusy(undo)}
            onClick={() => {
              onRun(undo);
            }}
            aria-keyshortcuts="Z"
            className="justify-start"
            title={actionLabel(t, undo)}
          >
            <Undo2 aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
            <span className="min-w-0 flex-1 truncate text-left">{actionLabel(t, undo)}</span>
            <span aria-hidden className="hidden shrink-0 lg:inline-flex">
              <Kbd>Z</Kbd>
            </span>
          </Button>
          {undoHint ? (
            <p role="note" className="rounded-sm bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
              {undoHint}
            </p>
          ) : null}
        </div>
      ) : null}
      {game.length ? (
        <div
          role="group"
          aria-label={t('control.more')}
          className="grid grid-cols-3 gap-1.5 border-t border-line pt-2.5"
        >
          {game.map((a) => (
            <ActionButton key={a.id} a={a} {...props} className="justify-center px-2" />
          ))}
        </div>
      ) : null}
    </section>
  );
}
