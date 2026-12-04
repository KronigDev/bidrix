import { useReducedMotion } from 'motion/react';

/**
 * Bewegungstokens für JS (motion/react). Spiegeln `--lx-ease-*` und `--lx-dur-*` in tokens.css; der Test
 * test/tokens.test.ts hält beide gleich. Dauern in Sekunden (motion-Konvention).
 */
export const EASE = {
  /** Betreten/Verlassen, Rückmeldung. */
  out: [0.23, 1, 0.32, 1],
  /** Bewegung auf dem Bildschirm (Leiter rückt, Zahl rollt). */
  'in-out': [0.77, 0, 0.175, 1],
  /** Schubladen, Blätter. */
  drawer: [0.32, 0.72, 0, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export const DURATION = {
  /** Druck auf Knöpfe. */
  press: 0.12,
  /** Hover, Farbe, Tooltip. */
  fast: 0.16,
  /** Popover, Dialog, Tabs. */
  base: 0.22,
  /** Toast. */
  slow: 0.32,
  /** Seltene Bühnenmomente: Gebot steigt, Antwort wird aufgedeckt. */
  stage: 0.52,
} as const;

/**
 * Dauer in Sekunden für `motion/react`, 0 bei `prefers-reduced-motion: reduce`. JS-Bewegung nutzt diesen Hook
 * oder liegt unter einem `MotionConfig` mit `reducedMotion` – nie feste Dauern ohne eines von beiden.
 */
export function useMotionDuration(key: keyof typeof DURATION): number {
  const reduce = useReducedMotion();
  return reduce ? 0 : DURATION[key];
}
