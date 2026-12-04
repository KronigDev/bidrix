import { Tabs as RTabs } from 'radix-ui';
import type { ReactNode } from 'react';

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
}: {
  items: TabItem[];
  value?: string;
  onValueChange?: (v: string) => void;
  label: string;
}) {
  return (
    <RTabs.Root value={value} onValueChange={onValueChange} defaultValue={items[0]?.value}>
      <RTabs.List aria-label={label} className="flex gap-1 border-b border-line">
        {items.map((t) => (
          <RTabs.Trigger
            key={t.value}
            value={t.value}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted transition-colors duration-(--lx-dur-fast) hover:text-ink data-[state=active]:border-accent data-[state=active]:font-semibold data-[state=active]:text-ink"
          >
            {t.label}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {items.map((t) => (
        <RTabs.Content key={t.value} value={t.value} className="pt-4 focus-visible:outline-none">
          {t.content}
        </RTabs.Content>
      ))}
    </RTabs.Root>
  );
}
