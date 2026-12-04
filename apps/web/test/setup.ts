import { cleanup } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { preloadPages } from '../src/app/lazy.tsx';
import { i18n } from '../src/lib/i18n.ts';

/** jsdom kennt matchMedia nicht; Tests können `setMedia` nutzen, um Präferenzen zu simulieren. */
const media = new Map<string, boolean>();
const listeners = new Set<() => void>();
export function setMedia(query: string, matches: boolean): void {
  media.set(query, matches);
  for (const l of listeners) l();
}

// Lazy geladene Bereiche vorab laden (nur die, die die Testdatei über den Router importiert): Seiten rendern dann
// ohne Ladezustand, Tests bleiben synchron.
beforeAll(preloadPages, 30_000);

beforeEach(() => {
  media.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return media.get(query) ?? false;
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
});

afterEach(() => {
  cleanup();
  listeners.clear();
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.unstubAllGlobals();
  void i18n.changeLanguage('de');
  vi.useRealTimers();
});

// jsdom kennt ResizeObserver nicht (Radix/dnd-kit messen damit).
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}
