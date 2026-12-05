import { X } from 'lucide-react';
import { Dialog as RDialog } from 'radix-ui';
import { useRef, type ReactNode } from 'react';
import { cx } from './cx.ts';

export const overlayClass =
  'fixed inset-0 z-40 bg-overlay transition-opacity duration-(--lx-dur-base) ease-out data-[state=closed]:opacity-0 data-[state=closed]:duration-(--lx-dur-fast) starting:opacity-0';
export const panelClass = cx(
  'fixed left-1/2 top-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto',
  'rounded-lg border border-line bg-surface p-6 shadow-pop',
  'transition-[opacity,scale] duration-(--lx-dur-base) ease-out data-[state=closed]:scale-[0.97] data-[state=closed]:opacity-0 data-[state=closed]:duration-(--lx-dur-fast) starting:scale-[0.97] starting:opacity-0',
);

/**
 * Fokus-Rückgabe für Dialoge ohne eigenen Auslöser (gesteuert über `open`): Radix kennt dann keinen Trigger und
 * ließe den Fokus beim Schließen auf `body` fallen. Gemerkt wird, was beim Öffnen fokussiert war.
 */
export function useReturnFocus(hasTrigger: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    },
    onCloseAutoFocus: (e: Event) => {
      const el = opener.current;
      opener.current = null;
      if (hasTrigger || !el?.isConnected) return;
      e.preventDefault();
      el.focus();
    },
  };
}

interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  closeLabel: string;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  closeLabel,
  children,
  footer,
  wide,
}: DialogProps) {
  const focus = useReturnFocus(Boolean(trigger));
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RDialog.Trigger asChild>{trigger}</RDialog.Trigger> : null}
      <RDialog.Portal>
        <RDialog.Overlay className={overlayClass} />
        <RDialog.Content
          className={cx(panelClass, wide && 'w-[min(48rem,calc(100vw-2rem))]')}
          aria-describedby={description ? undefined : undefined}
          {...focus}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="grid gap-1">
              <RDialog.Title className="font-display text-xl font-bold text-ink">{title}</RDialog.Title>
              {description ? (
                <RDialog.Description className="text-sm text-muted">{description}</RDialog.Description>
              ) : null}
            </div>
            <RDialog.Close
              className="lx-press -m-1 grid size-8 place-items-center rounded-sm text-muted hover:bg-surface-2 hover:text-ink"
              aria-label={closeLabel}
            >
              <X aria-hidden className="size-4" strokeWidth={1.5} />
            </RDialog.Close>
          </div>
          {children}
          {footer ? <div className="flex flex-wrap justify-end gap-2 pt-2">{footer}</div> : null}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
