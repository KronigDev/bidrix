import { createContext, useContext, useSyncExternalStore } from 'react';
import type { StageElement } from './stageOptions.ts';

/**
 * Umgebung der Bühne: `display` ist die 1920×1080-Leinwand (Typografie in Bühnenpixeln),
 * `watch` dieselben Bausteine responsiv für Zuschauer.
 */
export interface StageEnv {
  variant: 'display' | 'watch';
  hide: ReadonlySet<StageElement>;
  reduced: boolean;
  serverOffsetMs: number;
}

export const StageEnvContext = createContext<StageEnv>({
  variant: 'watch',
  hide: new Set(),
  reduced: false,
  serverOffsetMs: 0,
});

export function useStageEnv(): StageEnv {
  return useContext(StageEnvContext);
}

/** Ausblendbar über `?hide=…`. */
export function useShows(): (el: StageElement) => boolean {
  const { hide } = useStageEnv();
  return (el) => !hide.has(el);
}

/** Klassen je Variante: Leinwand (feste Bühnenpixel) oder responsiv (Zuschauer). */
export function useSize(): (display: string, watch: string) => string {
  const { variant } = useStageEnv();
  return (display, watch) => (variant === 'display' ? display : watch);
}

/** `--lx-ease-out` als Bezier für motion. */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(fn: () => void): () => void {
  const mq = window.matchMedia(REDUCED_QUERY);
  mq.addEventListener('change', fn);
  return () => {
    mq.removeEventListener('change', fn);
  };
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}
