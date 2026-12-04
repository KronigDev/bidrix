/** Gleitendes Fenster: höchstens `max` Treffer pro `windowMs`. */
export class SlidingWindow {
  readonly #max: number;
  readonly #windowMs: number;
  #hits: number[] = [];

  constructor(max: number, windowMs: number) {
    this.#max = max;
    this.#windowMs = windowMs;
  }

  hit(now: number): boolean {
    this.#hits = this.#hits.filter((t) => t > now - this.#windowMs);
    if (this.#hits.length >= this.#max) return false;
    this.#hits.push(now);
    return true;
  }
}
