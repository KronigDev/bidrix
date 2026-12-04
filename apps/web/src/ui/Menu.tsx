import { Check } from 'lucide-react';
import { DropdownMenu as RMenu } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

/**
 * Aufklappmenü (Radix DropdownMenu): Tastatur vollständig (Enter/Leertaste/Pfeil öffnet, Pfeile wandern, Enter
 * wählt, Escape schließt und gibt den Fokus an den Auslöser zurück). Öffnet aus seinem Auslöser heraus
 * (transform-origin von Radix), schließt schneller als es öffnet.
 */
export function Menu({
  trigger,
  children,
  align = 'end',
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** `preventDefault()` verhindert die Rückgabe des Fokus an den Auslöser (z. B. wenn er gerade umzieht). */
  onCloseAutoFocus?: (e: Event) => void;
}) {
  return (
    <RMenu.Root open={open} onOpenChange={onOpenChange}>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cx(
            'z-50 grid min-w-52 max-w-[min(20rem,calc(100vw-1rem))] gap-px rounded-md border border-line bg-surface p-1 text-ink shadow-pop',
            'origin-(--radix-dropdown-menu-content-transform-origin) transition-[opacity,scale] duration-(--lx-dur-fast) ease-out',
            'starting:scale-[0.97] starting:opacity-0 data-[state=closed]:scale-[0.97] data-[state=closed]:opacity-0 data-[state=closed]:duration-(--lx-dur-press)',
          )}
        >
          {children}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

const itemClass = cx(
  'relative flex h-9 cursor-default select-none items-center gap-2.5 rounded-sm px-2.5 text-sm',
  'data-[highlighted]:bg-surface-2 data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&>svg]:size-4 [&>svg]:shrink-0',
);

export function MenuItem({
  children,
  onSelect,
  icon,
  tone = 'default',
  disabled,
}: {
  children: ReactNode;
  onSelect: () => void;
  icon?: ReactNode;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}) {
  return (
    <RMenu.Item
      onSelect={onSelect}
      disabled={disabled}
      className={cx(itemClass, tone === 'danger' && 'text-danger')}
    >
      {icon}
      {children}
    </RMenu.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <RMenu.Label className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted">{children}</RMenu.Label>;
}

export function MenuSeparator() {
  return <RMenu.Separator className="-mx-1 my-1 h-px bg-line" />;
}

/** Einfachauswahl im Menü, z. B. „Zu Team verschieben“. */
export function MenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <RMenu.RadioGroup value={value} onValueChange={onValueChange} className="grid gap-px">
      {children}
    </RMenu.RadioGroup>
  );
}

export function MenuRadioItem({
  value,
  children,
  disabled,
  hint,
}: {
  value: string;
  children: ReactNode;
  disabled?: boolean;
  /** Kurzer Zusatz rechts, z. B. warum der Eintrag gesperrt ist; Teil des zugänglichen Namens. */
  hint?: ReactNode;
}) {
  return (
    <RMenu.RadioItem value={value} disabled={disabled} className={cx(itemClass, 'pr-8')}>
      {children}
      {hint ? <span className="ml-auto pl-2 text-xs text-muted">{hint}</span> : null}
      <RMenu.ItemIndicator className="absolute right-2.5 inline-flex">
        <Check aria-hidden className="size-4 text-accent-ink" strokeWidth={2} />
      </RMenu.ItemIndicator>
    </RMenu.RadioItem>
  );
}
