import { useId, type ReactNode } from 'react';

/** Seitenkopf für Arbeitsansichten (Einstellungen, Verlauf, Verwaltung). */
export function PageHeader({
  title,
  lead,
  actions,
}: {
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="grid gap-1.5">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {lead ? <p className="text-muted">{lead}</p> : null}
      </div>
      {actions}
    </div>
  );
}

/** Abschnitt mit Haarlinie: Titel und Erklärung links, Inhalt rechts (ab lg). */
export function Section({
  title,
  body,
  action,
  children,
}: {
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="grid gap-5 border-t border-line py-8 lg:grid-cols-[18rem_1fr] lg:gap-10"
    >
      <div className="grid content-start gap-1.5">
        <h2 id={id} className="text-base font-semibold text-ink">
          {title}
        </h2>
        {body ? <p className="text-sm text-muted">{body}</p> : null}
        {action ? <div className="pt-2">{action}</div> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Tabellenkopfzelle und -zelle im ruhigen Steuerpult-Stil. */
export const th = 'h-9 px-3 text-left text-xs font-medium text-muted first:pl-0 last:pr-0';
export const td = 'px-3 py-2.5 align-middle first:pl-0 last:pr-0';
export const row = 'border-t border-line';
