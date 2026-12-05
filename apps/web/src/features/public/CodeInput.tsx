import type { Ref } from 'react';
import { normalizeCodeInput, ROOM_CODE_LENGTH } from '../../lib/roomCode.ts';
import { cx } from '../../ui/index.ts';

/** Raumcode-Feld: Monospace, Großbuchstaben, ungültige Zeichen fallen weg (0/O, 1/I/L, Leerzeichen, Bindestriche). */
export function CodeInput({
  value,
  onChange,
  id,
  ref,
  className,
  ...aria
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  ref?: Ref<HTMLInputElement>;
  className?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  return (
    <input
      ref={ref}
      id={id}
      value={value}
      onChange={(e) => {
        onChange(normalizeCodeInput(e.target.value));
      }}
      inputMode="text"
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      maxLength={ROOM_CODE_LENGTH + 8}
      placeholder="ABC234"
      className={cx(
        'h-14 w-full rounded-sm border border-state bg-surface px-4 text-center font-mono text-2xl font-semibold tracking-[0.35em] text-ink uppercase placeholder:text-faint/60',
        // Fokus wie überall: der globale 2-px-Ring (kein abgeschwächter Schatten); Rand ≥ 3:1 wie bei Input.
        'transition-[border-color] duration-150 hover:border-ink/70 focus-visible:border-accent',
        className,
      )}
      {...aria}
    />
  );
}
