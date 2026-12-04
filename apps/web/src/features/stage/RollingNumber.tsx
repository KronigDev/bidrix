import { motion } from 'motion/react';
import { cx } from '../../ui/index.ts';
import { useStageEnv } from './stageEnv.ts';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Zeilenhöhe einer Ziffer in em – etwas Luft, damit Bricolage Grotesque nicht beschnitten wird. */
const STEP = 1.08;
/** `--lx-ease-in-out` und `--lx-dur-stage`: die Zahl bewegt sich auf dem Schirm (DESIGN.md, Signatur-Moment). */
const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

function Digit({ value, roll }: { value: number; roll: boolean }) {
  return (
    <span className="relative inline-block overflow-hidden" style={{ height: `${String(STEP)}em` }}>
      <span className="invisible block" style={{ lineHeight: `${String(STEP)}em` }}>
        0
      </span>
      <motion.span
        className="absolute inset-x-0 top-0 flex flex-col"
        initial={false}
        animate={{ y: `${String(-value * STEP)}em` }}
        transition={roll ? { duration: 0.52, ease: EASE_IN_OUT } : { duration: 0 }}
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
 * Zahl mit rollenden Ziffern (Gebot, Punkte). Ziffern sind nach Stelle von rechts verankert, damit 9 → 10 nur die
 * Einer rollen lässt; ein neuer Wert mitten im Rollen setzt am aktuellen Stand an. Bei reduzierter Bewegung springt
 * die Zahl (`data-roll="off"`). Screenreader lesen die Zahl als Ganzes.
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
  const roll = !reduced;
  const chars = Array.from(String(value));
  return (
    <span
      data-testid={testId}
      data-roll={roll ? 'on' : 'off'}
      className={cx('lx-num inline-flex items-start', className)}
    >
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex">
        {chars.map((c, i) => {
          const key = chars.length - i;
          return /\d/u.test(c) ? (
            <Digit key={key} value={Number(c)} roll={roll} />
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
