import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx.ts';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  size?: 'sm' | 'md';
  tone?: 'default' | 'danger';
  ref?: Ref<HTMLButtonElement>;
}

/** Quadratischer Knopf mit Pflicht-Beschriftung für Screenreader; Trefferfläche ≥ 32 px. */
export function IconButton({
  label,
  icon,
  size = 'md',
  tone = 'default',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        'lx-press inline-grid shrink-0 place-items-center rounded-sm text-muted transition-[background-color,color,transform] duration-(--lx-dur-fast) ease-out',
        'hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50',
        tone === 'danger' && 'hover:text-danger',
        size === 'sm' ? 'size-8 [&>svg]:size-4' : 'size-10 [&>svg]:size-5',
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
