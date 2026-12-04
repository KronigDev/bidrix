import type { TeamColor } from '@bidrix/shared';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

/**
 * Team-Plakette. `solid`: Teamfarbe als Fläche, Name in Tinte (≥ 4,5:1 je Farbe). `outline`: Fläche bleibt neutral,
 * Farbe als Rand, Punkt und Text in der lesbaren `ink`-Variante. Die Farbe ist nie die einzige Information:
 * der Name steht immer daneben.
 */
export function TeamChip({
  color,
  name,
  variant = 'solid',
  size = 'md',
  trailing,
  className,
}: {
  color: TeamColor;
  name: ReactNode;
  variant?: 'solid' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-team={color}
      className={cx(
        'inline-flex max-w-full items-center rounded-full font-semibold whitespace-nowrap',
        variant === 'solid' ? 'bg-team text-team-on' : 'border-2 border-team-ink bg-surface text-team-ink',
        size === 'sm' && 'h-6 gap-1.5 px-2.5 text-xs',
        size === 'md' && 'h-8 gap-2 px-3 text-sm',
        size === 'lg' && 'h-11 gap-2.5 px-4 text-base',
        className,
      )}
    >
      <span
        aria-hidden
        className={cx('size-2 shrink-0 rounded-full', variant === 'solid' ? 'bg-team-on/80' : 'bg-team-ink')}
      />
      <span className="truncate">{name}</span>
      {trailing ? <span className="lx-num opacity-80">{trailing}</span> : null}
    </span>
  );
}
