import { randomUUID } from 'node:crypto';
import type { TimerIntent } from '@bidrix/game-engine';
import type { GameService } from './service.ts';

type Handle = unknown;

export interface TimerSchedulerDeps {
  games: Pick<GameService, 'execute'>;
  now: () => number;
  setTimer?: (fn: () => void, ms: number) => Handle;
  clearTimer?: (h: Handle) => void;
  log: { error(obj: unknown, msg: string): void };
}

const IGNORED = new Set(['STALE_VERSION', 'INVALID_TRANSITION', 'NOT_FOUND']);
/** Node-Timer vertragen höchstens ~24,8 Tage; längere Fristen werden in Etappen geplant. */
const MAX_DELAY = 2_147_000_000;

/**
 * Ein Timer pro Raum. Läuft eine Frist ab, wird `timer.expire` mit der zugehörigen Version ausgeführt;
 * veraltete Timer scheitern an `STALE_VERSION` und werden still verworfen.
 */
export class TimerScheduler {
  readonly #d: Required<TimerSchedulerDeps>;
  readonly #timers = new Map<string, Handle>();
  readonly #running = new Set<Promise<unknown>>();

  constructor(deps: TimerSchedulerDeps) {
    this.#d = {
      setTimer: (fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      },
      clearTimer: (h) => {
        clearTimeout(h as NodeJS.Timeout);
      },
      ...deps,
    };
  }

  apply(roomId: string, intent: TimerIntent): void {
    if (intent.kind === 'none') return;
    this.cancel(roomId);
    if (intent.kind === 'clear') return;
    const delay = Math.max(0, intent.deadlineAt - this.#d.now());
    const fire = () => {
      this.#timers.delete(roomId);
      if (intent.deadlineAt > this.#d.now() + 50) {
        this.apply(roomId, intent);
        return;
      }
      this.#track(this.#expire(roomId, intent.version));
    };
    this.#timers.set(roomId, this.#d.setTimer(fire, Math.min(delay, MAX_DELAY)));
  }

  cancel(roomId: string): void {
    const h = this.#timers.get(roomId);
    if (h !== undefined) this.#d.clearTimer(h);
    this.#timers.delete(roomId);
  }

  clearAll(): void {
    for (const id of [...this.#timers.keys()]) this.cancel(id);
  }

  get size(): number {
    return this.#timers.size;
  }

  /** Wartet auf laufende Ablaufbefehle (Tests, Shutdown). */
  async idle(): Promise<void> {
    while (this.#running.size > 0) await Promise.allSettled([...this.#running]);
  }

  #track(p: Promise<unknown>): void {
    this.#running.add(p);
    void p.finally(() => this.#running.delete(p));
  }

  async #expire(roomId: string, version: number): Promise<void> {
    const r = await this.#d.games.execute({
      roomId,
      actor: { role: 'system' },
      actorRef: null,
      actionId: randomUUID(),
      command: { type: 'timer.expire', expectedVersion: version },
    });
    if (!r.ok && !IGNORED.has(r.error)) this.#d.log.error({ roomId, error: r.error }, 'timer expiry failed');
  }
}
