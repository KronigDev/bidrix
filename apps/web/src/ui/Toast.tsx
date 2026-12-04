import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { cx } from './cx.ts';

export type ToastTone = 'info' | 'success' | 'danger';
interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

let items: ToastItem[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => {
  for (const s of subs) s();
};

export function dismissToast(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

/** Kurze Rückmeldung; Fehler bleiben länger stehen. Höchstens drei gleichzeitig. */
export function toast(message: string, tone: ToastTone = 'info'): number {
  const id = ++seq;
  items = [...items.filter((t) => t.message !== message), { id, message, tone }].slice(-3);
  emit();
  setTimeout(
    () => {
      dismissToast(id);
    },
    tone === 'danger' ? 8000 : 4000,
  );
  return id;
}

const ICON = { info: Info, success: CircleCheck, danger: CircleAlert } as const;

export function Toaster({ closeLabel }: { closeLabel: string }) {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => items,
  );
  return (
    <div
      aria-live="polite"
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4"
    >
      {list.map((t) => {
        const Icon = ICON[t.tone];
        return (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto flex max-w-md items-start gap-3 rounded-md border border-line bg-surface py-2.5 pl-3 pr-2 text-sm text-ink shadow-pop',
              'transition-[opacity,translate] duration-(--lx-dur-slow) ease-out starting:translate-y-2 starting:opacity-0',
            )}
          >
            <Icon
              aria-hidden
              strokeWidth={1.5}
              className={cx(
                'mt-0.5 size-4 shrink-0',
                t.tone === 'success' && 'text-success',
                t.tone === 'danger' && 'text-danger',
                t.tone === 'info' && 'text-accent-ink',
              )}
            />
            <span className="flex-1">{t.message}</span>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={() => {
                dismissToast(t.id);
              }}
              className="-my-1 grid size-7 place-items-center rounded-sm text-muted hover:bg-surface-2 hover:text-ink"
            >
              <X aria-hidden className="size-3.5" strokeWidth={1.5} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
