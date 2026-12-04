import { motion } from 'motion/react';
import { cx } from '../../ui/index.ts';
import { EASE_OUT, useStageEnv } from './stageEnv.ts';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Zeilenhöhe einer Ziffer in em – etwas Luft, damit Bricolage Grotesque nicht beschnitten wird. */
const STEP = 1.15;

function Digit({ value, reduced }: { value: number; reduced: boolean }) {
  return (
    <span className="relative inline-block overflow-hidden" style={{ height: `${String(STEP)}em` }}>
      <span className="invisible block" style={{ lineHeight: `${String(STEP)}em` }}>
        0
      </span>
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col"
        initial={false}
        animate={{ y: `${String(-value * STEP)}em` }}
        transition={reduced ? { duration: 0 } : { duration: 0.42, ease: EASE_OUT }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="block text-center" style={{ lineHeight: `${String(STEP)}em` }}>
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

/**
 * Punktestand mit rollenden Ziffern (Signatur-Bewegung). Ziffern sind nach Stelle von rechts verankert,
 * damit 9 → 10 nur die Einer rollen lässt. Screenreader lesen die Zahl als Ganzes.
 */
export function RollingNumber({
  value,
  className,
  testId,
}: {
  value: number;
  className?: string;
  testId?: string;
}) {
  const { reduced } = useStageEnv();
  const chars = Array.from(String(value));
  return (
    <span data-testid={testId} className={cx('lx-num inline-flex items-start', className)}>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex">
        {chars.map((c, i) => {
          const key = chars.length - i;
          return /\d/u.test(c) ? (
            <Digit key={key} value={Number(c)} reduced={reduced} />
          ) : (
            <span key={key} style={{ lineHeight: `${String(STEP)}em` }}>
              {c}
            </span>
          );
        })}
      </span>
    </span>
  );
}
