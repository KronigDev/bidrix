/** Zählt Fehlversuche pro Schlüssel in einem festen Zeitfenster (Einzelinstanz, im Speicher). */
export class FailureLimiter {
  readonly #max: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #hits = new Map<string, { count: number; resetAt: number }>();

  constructor(max: number, windowMs: number, now: () => number) {
    this.#max = max;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  blocked(key: string): boolean {
    const e = this.#hits.get(key);
    if (!e) return false;
    if (e.resetAt <= this.#now()) {
      this.#hits.delete(key);
      return false;
    }
    return e.count >= this.#max;
  }

  fail(key: string): void {
    const now = this.#now();
    const e = this.#hits.get(key);
    if (!e || e.resetAt <= now) this.#hits.set(key, { count: 1, resetAt: now + this.#windowMs });
    else e.count++;
    if (this.#hits.size > 10_000) this.#prune(now);
  }

  #prune(now: number): void {
    for (const [k, v] of this.#hits) if (v.resetAt <= now) this.#hits.delete(k);
  }
}
