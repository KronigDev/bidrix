import { Tabs as RTabs } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

interface TabItem {
  value: string;
  label: ReactNode;
  content: ReactNode;
}

export function Tabs({
  items,
  value,
  onValueChange,
  label,
  size = 'md',
  keepMounted = false,
}: {
  items: TabItem[];
  value?: string;
  onValueChange?: (v: string) => void;
  label: string;
  /** `lg`: Spieleransicht – gleich breite Tabs, Trefferfläche ≥ 44 px. */
  size?: 'md' | 'lg';
  /**
   * Inaktive Inhalte bleiben gemountet (nur versteckt), damit Eingaben wie halb getippte Entwürfe einen Tabwechsel
   * überleben. Nur mit gesteuertem `value`.
   */
  keepMounted?: boolean;
}) {
  return (
    <RTabs.Root value={value} onValueChange={onValueChange} defaultValue={items[0]?.value}>
      <RTabs.List aria-label={label} className="flex gap-1 border-b border-line">
        {items.map((t) => (
          <RTabs.Trigger
            key={t.value}
            value={t.value}
            className={cx(
              '-mb-px border-b-2 border-transparent font-medium text-muted transition-colors duration-(--lx-dur-fast) select-none hover:text-ink data-[state=active]:border-accent data-[state=active]:font-semibold data-[state=active]:text-ink',
              size === 'lg'
                ? 'inline-flex min-h-12 flex-1 items-center justify-center gap-2 px-3 text-base'
                : 'px-3 py-2 text-sm',
            )}
          >
            {t.label}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {items.map((t) =>
        keepMounted ? (
          <RTabs.Content
            key={t.value}
            value={t.value}
            forceMount
            className="pt-4 focus-visible:outline-none data-[state=inactive]:hidden"
          >
            <div hidden={value !== t.value}>{t.content}</div>
          </RTabs.Content>
        ) : (
          <RTabs.Content key={t.value} value={t.value} className="pt-4 focus-visible:outline-none">
            {t.content}
          </RTabs.Content>
        ),
      )}
    </RTabs.Root>
  );
}
