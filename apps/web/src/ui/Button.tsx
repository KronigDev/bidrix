import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx.ts';
import { Spinner } from './Spinner.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  icon?: ReactNode;
  iconEnd?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const VARIANTS: Record<ButtonVariant, string> = {
  // Gebotsorange mit Tinte (5,2:1); Hover wird heller, nicht dunkler – Tinte gewinnt dabei Kontrast.
  primary: 'border-transparent bg-accent text-accent-fg hover:bg-accent-hover',
  secondary: 'lx-plate text-ink hover:border-line-strong hover:bg-surface-2',
  ghost: 'border-transparent text-ink hover:bg-surface-2',
  danger: 'border-transparent bg-danger text-danger-fg hover:bg-danger-hover',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[0.8125rem] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-base gap-2.5',
  // Spieleransicht: Bieten, Passen, Gebot abgeben – große Daumenziele.
  xl: 'h-14 px-6 text-lg gap-3 rounded-md',
};

export function buttonClass(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  extra?: string,
): string {
  return cx(
    'lx-press relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-sm border font-semibold',
    'transition-[background-color,border-color,color,transform] duration-(--lx-dur-fast) ease-out',
    // Gesperrt wirkt blass; beschäftigt (aria-busy) bleibt voll deckend, damit der Spinner sichtbar ist.
    '[&:disabled:not([aria-busy])]:cursor-not-allowed [&:disabled:not([aria-busy])]:opacity-50 aria-busy:cursor-progress',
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
          // opacity statt visibility: das Label bleibt der zugängliche Name des Knopfes.
          busy && 'opacity-0',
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
