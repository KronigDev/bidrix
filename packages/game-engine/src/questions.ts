import type { Ctx } from './types.ts';

/** Zieht einen 32-Bit-Seed aus dem Zufall des Kontexts (einziger Zufallszugriff beim Mischen). */
export function drawSeed(ctx: Ctx): number {
  return Math.floor(ctx.random() * 0x1_0000_0000) >>> 0;
}

/** mulberry32: kleiner, deterministischer PRNG mit lokalem Zustand. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

/**
 * Fisher-Yates mit festem Seed. Rein: gleicher Seed und gleiche Eingabe ergeben immer dieselbe
 * Reihenfolge; die Eingabe bleibt unverändert. Der Seed steht im Spielzustand (`questionSeed`).
 */
export function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  const rnd = prng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
