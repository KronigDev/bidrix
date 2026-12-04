import type { ReactNode } from 'react';

/** Schmale, ruhige Spalte für Formulare (Login, Setup, Beitritt). */
export function AuthPanel({
  title,
  lead,
  children,
  aside,
}: {
  title: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-md gap-6 px-4 pb-16 pt-8 sm:pt-16">
      <div className="grid gap-2">
        <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
        {lead ? <p className="text-muted">{lead}</p> : null}
      </div>
      {children}
      {aside ? <div className="border-t border-line pt-4 text-sm text-muted">{aside}</div> : null}
    </div>
  );
}

export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="rounded-sm border border-danger/35 bg-danger-soft px-3 py-2 text-sm font-medium text-danger"
    >
      {children}
    </p>
  );
}
