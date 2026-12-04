import type { ReactNode } from 'react';

/** Leerer Zustand: sagt, was hier hingehört, und bietet den nächsten Schritt an. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-3 rounded-md border border-dashed border-line-strong px-6 py-10 text-center">
      {icon ? <div className="text-faint [&>svg]:size-7">{icon}</div> : null}
      <div className="grid max-w-sm gap-1">
        <p className="font-semibold text-ink">{title}</p>
        {body ? <p className="text-sm text-muted">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}
