import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return (
    // Erbt die Textfarbe der Umgebung: in gefüllten Knöpfen so lesbar wie deren Beschriftung, in Hinweisen gedämpft.
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-[4px] border border-b-2 border-current/35 bg-transparent px-1 font-mono text-[0.6875rem] font-medium text-current">
      {children}
    </kbd>
  );
}
