import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../../ui/index.ts';
import { useStageEnv } from './stageEnv.ts';

/** Zwei Umläufe 0–9: so rollt 9 → 0 vorwärts über den Übertrag (und 0 → 9 rückwärts), ohne Sprung. */
const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Zeilenhöhe einer Ziffer in em – etwas Luft, damit Bricolage Grotesque nicht beschnitten wird. */
const STEP = 1.08;
/** `--lx-ease-in-out` und `--lx-dur-stage`: die Zahl bewegt sich auf dem Schirm (DESIGN.md, Signatur-Moment). */
const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

/**
 * Nächstes Ziel einer Walze auf dem doppelten Streifen. `from`: bisheriges Ziel (0–19), `value`: neue Ziffer.
 * Vorwärts (`up`) dreht die Walze aufwärts durch die Ziffern, sonst abwärts. Liefe das Ziel aus dem Streifen, wird
 * alles um einen Umlauf versetzt (`shift`, gleicher Anblick). `null`: die Ziffer bleibt.
 */
export function wheelStep(from: number, value: number, up: boolean): { to: number; shift: number } | null {
  const digit = from % 10;
  if (digit === value) return null;
  const to = up ? from + ((value - digit + 10) % 10) : from - ((digit - value + 10) % 10);
  if (to > STRIP.length - 1) return { to: to - 10, shift: -10 };
  if (to < 0) return { to: to + 10, shift: 10 };
  return { to, shift: 0 };
}

/**
 * Eine Ziffernwalze. `up`: die ganze Zahl ist gestiegen, die Walze dreht vorwärts (7 → 2 über 8, 9, 0, 1), sonst
 * rückwärts. Die Position läuft auf dem doppelten Streifen und wird nach dem Rollen auf 0–9 zurückgesetzt; das ist
 * unsichtbar, weil beide Umläufe gleich aussehen.
 */
function Digit({ value, roll, up }: { value: number; roll: boolean; up: boolean }) {
  const pos = useMotionValue(value);
  const y = useTransform(pos, (p) => `${String(-p * STEP)}em`);
  // Ziel der laufenden Bewegung (0–19); Ausgangspunkt für einen neuen Wert mitten im Rollen.
  const target = useRef(value);
  useEffect(() => {
    if (!roll) {
      pos.set(value);
      target.current = value;
      return;
    }
    const step = wheelStep(target.current, value, up);
    if (!step) return;
    const { to, shift } = step;
    if (shift !== 0) pos.set(pos.get() + shift);
    target.current = to;
    const controls = animate(pos, to, {
      duration: 0.52,
      ease: EASE_IN_OUT,
      onComplete: () => {
        pos.set(to % 10);
        target.current = to % 10;
      },
    });
    return () => {
      controls.stop();
    };
  }, [value, up, roll, pos]);
  return (
    <span className="relative inline-block overflow-hidden" style={{ height: `${String(STEP)}em` }}>
      <span className="invisible block" style={{ lineHeight: `${String(STEP)}em` }}>
        0
      </span>
      <motion.span className="absolute inset-x-0 top-0 flex flex-col" style={{ y }}>
        {STRIP.map((d, i) => (
          <span key={i} className="block text-center" style={{ lineHeight: `${String(STEP)}em` }}>
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

/**
 * Zahl mit rollenden Ziffern (Gebot, Punkte). Ziffern sind nach Stelle von rechts verankert, damit 9 → 10 nur die
 * Einer rollen lässt; steigt die Zahl, rollen die Ziffern vorwärts (9 → 0 über den Übertrag); ein neuer Wert mitten im Rollen setzt am aktuellen Stand an. Bei reduzierter Bewegung springt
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
  // Richtung der ganzen Zahl: steigt sie, rollen alle Ziffern vorwärts (auch über den Übertrag).
  const [prev, setPrev] = useState(value);
  const [up, setUp] = useState(true);
  if (prev !== value) {
    setPrev(value);
    setUp(value > prev);
  }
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
            <Digit key={key} value={Number(c)} roll={roll} up={up} />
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
