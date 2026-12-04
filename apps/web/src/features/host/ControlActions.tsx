import { useTranslation } from 'react-i18next';
import { Button, cx, Kbd } from '../../ui/index.ts';
import type { ControlAction } from './actions.ts';

interface Props {
  actions: ControlAction[];
  isBusy: (a: ControlAction) => boolean;
  onRun: (a: ControlAction) => void;
}

function ActionButton({
  a,
  isBusy,
  onRun,
  size = 'md',
  className,
}: { a: ControlAction; size?: 'sm' | 'md' | 'lg'; className?: string } & Omit<Props, 'actions'>) {
  const { t } = useTranslation();
  const variant =
    a.tone === 'primary' ? 'primary' : a.tone === 'danger' && a.group === 'judge' ? 'danger' : 'secondary';
  return (
    <Button
      variant={variant}
      size={size}
      disabled={a.disabled}
      busy={isBusy(a)}
      onClick={() => {
        onRun(a);
      }}
      className={cx(
        'justify-between',
        a.tone === 'danger' && a.group !== 'judge' && 'text-danger',
        className,
      )}
      aria-keyshortcuts={a.shortcut === 'Space' ? 'Space' : a.shortcut}
    >
      <span className={cx('truncate', a.shortcut && 'flex-1 text-left')}>
        {t(a.labelKey, a.labelArgs ?? {})}
      </span>
      {a.shortcut ? (
        <span className="hidden lg:inline-flex">
          <Kbd>{a.shortcut}</Kbd>
        </span>
      ) : null}
    </Button>
  );
}

export function ControlActions({ actions, isBusy, onRun }: Props) {
  const { t } = useTranslation();
  const primary = actions.find((a) => a.primary);
  const judge = actions.filter((a) => a.group === 'judge' && !a.primary);
  const flow = actions.filter((a) => a.group === 'flow' && !a.primary);
  const timer = actions.filter((a) => a.group === 'timer');
  const game = actions.filter((a) => a.group === 'game');
  const undo = actions.find((a) => a.group === 'undo');
  const props = { isBusy, onRun };
  return (
    <section aria-labelledby="ctl-actions-h" className="grid content-start gap-3">
      <h2 id="ctl-actions-h" className="text-sm font-semibold">
        {t('control.actions')}
      </h2>
      {primary ? <ActionButton a={primary} size="lg" className="w-full" {...props} /> : null}
      {judge.length ? (
        <div className="grid grid-cols-2 gap-2">
          {judge.map((a) => (
            <ActionButton key={a.id} a={a} {...props} />
          ))}
        </div>
      ) : null}
      {flow.length ? (
        <div className="grid gap-1.5">
          {flow.map((a) => (
            <ActionButton key={a.id} a={a} size="sm" {...props} />
          ))}
        </div>
      ) : null}
      {timer.length ? (
        <div
          role="group"
          aria-label={t('control.timer')}
          className="grid grid-cols-2 gap-1.5 border-t border-line pt-3"
        >
          {timer.map((a) => (
            <ActionButton
              key={a.id}
              a={a}
              size="sm"
              className={a.id === 'timer.minus' || a.id === 'timer.plus' ? undefined : 'col-span-2'}
              {...props}
            />
          ))}
        </div>
      ) : null}
      {undo ? <ActionButton a={undo} size="sm" {...props} /> : null}
      {game.length ? (
        <div role="group" aria-label={t('control.more')} className="grid gap-1.5 border-t border-line pt-3">
          {game.map((a) => (
            <ActionButton key={a.id} a={a} size="sm" {...props} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Feste Aktionsleiste unter 1024 px: Primäraktion und Rückgängig. */
export function MobileActionBar({ actions, isBusy, onRun }: Props) {
  const primary = actions.find((a) => a.primary);
  const undo = actions.find((a) => a.group === 'undo');
  if (!primary && !undo) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      {undo ? <ActionButton a={undo} isBusy={isBusy} onRun={onRun} /> : null}
      {primary ? <ActionButton a={primary} isBusy={isBusy} onRun={onRun} className="flex-1" /> : null}
    </div>
  );
}
