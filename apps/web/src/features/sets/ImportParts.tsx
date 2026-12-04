import { CircleAlert, CircleCheck, Upload } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { buttonClass, cx } from '../../ui/index.ts';

/** Bausteine für Import-Dialoge: Datei wählen, Fehlerliste mit Pfaden/Zeilen, Erfolgszeile. */

export function FilePick({
  accept,
  label,
  onText,
}: {
  accept: string;
  label: string;
  onText: (text: string, name: string) => void;
}) {
  const id = useId();
  return (
    <>
      <input
        id={id}
        type="file"
        accept={accept}
        className="peer sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            void f.text().then((txt) => {
              onText(txt, f.name);
            });
        }}
      />
      <label
        htmlFor={id}
        className={cx(
          buttonClass('secondary', 'sm'),
          'cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--lx-focus)',
        )}
      >
        <Upload aria-hidden strokeWidth={1.5} className="size-[1.1em]" />
        {label}
      </label>
    </>
  );
}

export interface ProblemItem {
  where: string;
  message: string;
}

const MAX_SHOWN = 50;

export function ProblemList({ title, items }: { title: ReactNode; items: ProblemItem[] }) {
  const { t } = useTranslation();
  const shown = items.slice(0, MAX_SHOWN);
  return (
    <div role="alert" className="grid gap-2 rounded-sm border border-danger/35 bg-danger-soft p-3 text-sm">
      <p className="flex items-center gap-2 font-medium text-danger">
        <CircleAlert aria-hidden strokeWidth={1.5} className="size-4 shrink-0" />
        {title}
      </p>
      <ul className="grid max-h-64 gap-1 overflow-auto">
        {shown.map((p, i) => (
          <li key={i} className="grid gap-x-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
            <code className="truncate font-mono text-xs leading-5 text-ink" title={p.where}>
              {p.where}
            </code>
            <span className="text-ink">{p.message}</span>
          </li>
        ))}
      </ul>
      {items.length > shown.length ? (
        <p className="text-xs text-muted">{t('setImport.more', { count: items.length - shown.length })}</p>
      ) : null}
    </div>
  );
}

export function OkLine({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
      <CircleCheck aria-hidden strokeWidth={1.5} className="size-4 shrink-0" />
      {children}
    </p>
  );
}
