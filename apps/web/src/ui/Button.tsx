import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx.ts';
import { Spinner } from './Spinner.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  icon?: ReactNode;
  iconEnd?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover border-transparent',
  secondary: 'lx-plate text-ink hover:border-line-strong',
  ghost: 'border-transparent text-ink hover:bg-surface-2',
  danger: 'bg-danger text-white border-transparent hover:brightness-110 dark:text-[#1a0508]',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[0.8125rem] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-base gap-2.5',
};

export function buttonClass(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  extra?: string,
): string {
  return cx(
    'lx-press relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-sm border font-medium',
    'transition-[background-color,border-color,color,transform] duration-150',
    'disabled:cursor-not-allowed disabled:opacity-55',
    VARIANTS[variant],
    SIZES[size],
    extra,
  );
}

/** Busy hält die Breite: der Inhalt bleibt im Layout (unsichtbar), der Spinner liegt darüber. */
export function Button({
  variant = 'secondary',
  size = 'md',
  busy = false,
  icon,
  iconEnd = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      <span
        className={cx(
          'inline-flex items-center gap-[inherit]',
          iconEnd && 'flex-row-reverse',
          busy && 'invisible',
        )}
      >
        {icon ? (
          <span aria-hidden className="inline-flex shrink-0 [&>svg]:size-[1.1em]">
            {icon}
          </span>
        ) : null}
        {children}
      </span>
      {busy ? (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
        </span>
      ) : null}
    </button>
  );
}
