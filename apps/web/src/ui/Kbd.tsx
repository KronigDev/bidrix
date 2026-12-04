import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-[4px] border border-line border-b-2 bg-surface px-1 font-mono text-[0.6875rem] font-medium text-muted">
      {children}
    </kbd>
  );
}
