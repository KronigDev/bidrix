interface OpenBatch {
  kind: string;
  items: unknown[];
  settle: { resolve(v: unknown): void; reject(e: unknown): void }[];
}

/** Höchstzahl gebündelter Aufgaben je Durchlauf; begrenzt die Dauer einer Transaktion. */
export const MAX_BATCH = 64;

/**
 * Serielle Ausführung pro Raum. Aufgaben verschiedener Räume laufen unabhängig;
 * ein Fehler einer Aufgabe blockiert nachfolgende nicht.
 *
 * `batch` bündelt gleichartige Aufgaben, die eintreffen, während der Raum noch beschäftigt ist, zu einem
 * Durchlauf. Die Reihenfolge bleibt dieselbe wie bei einzelner Ausführung: Ein gewöhnliches `run` schließt
 * den offenen Bündel, spätere Aufgaben landen dahinter.
 */
export class RoomQueue {
  readonly #tails = new Map<string, Promise<unknown>>();
  readonly #open = new Map<string, OpenBatch>();

  run<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    this.#open.delete(roomId);
    return this.#enqueue(roomId, fn);
  }

  /**
   * Reiht `item` ein. Alle Aufgaben eines Bündels gehen gemeinsam an `runner`, der für jede Aufgabe genau ein
   * Ergebnis in derselben Reihenfolge liefert. Wirft `runner`, scheitern alle Aufgaben des Bündels.
   */
  batch<I, R>(roomId: string, kind: string, item: I, runner: (items: I[]) => Promise<R[]>): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      const settle = { resolve: resolve as (v: unknown) => void, reject };
      const open = this.#open.get(roomId);
      if (open?.kind === kind && open.items.length < MAX_BATCH) {
        open.items.push(item);
        open.settle.push(settle);
        return;
      }
      const b: OpenBatch = { kind, items: [item], settle: [settle] };
      this.#open.set(roomId, b);
      void this.#enqueue(roomId, async () => {
        // Ab Beginn der Ausführung nimmt das Bündel nichts mehr auf.
        if (this.#open.get(roomId) === b) this.#open.delete(roomId);
        try {
          const results = await runner(b.items as I[]);
          if (results.length !== b.items.length) throw new Error('batch result count mismatch');
          b.settle.forEach((s, i) => {
            s.resolve(results[i]);
          });
        } catch (err) {
          for (const s of b.settle) s.reject(err);
        }
      });
    });
  }

  #enqueue<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.#tails.get(roomId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.#tails.set(roomId, tail);
    void tail.then(() => {
      if (this.#tails.get(roomId) === tail) this.#tails.delete(roomId);
    });
    return next;
  }

  get size(): number {
    return this.#tails.size;
  }
}
