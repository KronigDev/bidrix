import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.ts';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Executor = Db | Tx;

export interface Database {
  pool: pg.Pool;
  db: Db;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export interface PoolOptions {
  max?: number;
  statementTimeoutMs?: number;
  /** Zeitlimit für den Aufbau einer neuen Verbindung (nicht für das Warten auf eine freie). */
  connectionTimeoutMs?: number;
  /** Gesamtzeitgrenze für das Warten auf eine freie Verbindung in der Warteschlange. */
  queueTimeoutMs?: number;
}

/** Fehlermeldung, wenn eine Anfrage länger als die Gesamtzeitgrenze auf eine Verbindung gewartet hat. */
export const QUEUE_TIMEOUT = 'DB_QUEUE_TIMEOUT';

/**
 * Wie lange eine Anfrage höchstens auf eine freie Verbindung wartet. Clients wiederholen ein unbeantwortetes
 * Kommando nach 5 s bis zu zweimal (gleiche actionId); nach 15 s wartet niemand mehr auf die Antwort.
 */
export const DEFAULT_QUEUE_TIMEOUT_MS = 15_000;

interface Waiter {
  admit: () => void;
  timer: NodeJS.Timeout;
}

/**
 * Faire Warteschlange (FIFO) vor dem Pool: höchstens `limit` gleichzeitige Ausleihen; wer warten muss, wartet in
 * Ankunftsreihenfolge bis zur Gesamtzeitgrenze. So endet ein kurzer Engpass nicht im Verbindungs-Timeout von
 * `pg`, der nur für den Aufbau neuer Verbindungen gedacht ist.
 */
export class FairGate {
  readonly #limit: number;
  readonly #timeoutMs: number;
  #active = 0;
  readonly #queue: Waiter[] = [];

  constructor(limit: number, timeoutMs: number) {
    this.#limit = Math.max(1, limit);
    this.#timeoutMs = timeoutMs;
  }

  get waiting(): number {
    return this.#queue.length;
  }

  /** Liefert die Freigabe; mehrfaches Aufrufen gibt den Platz nur einmal frei. */
  acquire(): Promise<() => void> {
    if (this.#active < this.#limit && this.#queue.length === 0) {
      this.#active++;
      return Promise.resolve(this.#releaser());
    }
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        admit: () => {
          clearTimeout(waiter.timer);
          resolve(this.#releaser());
        },
        timer: setTimeout(() => {
          const i = this.#queue.indexOf(waiter);
          if (i >= 0) this.#queue.splice(i, 1);
          reject(new Error(QUEUE_TIMEOUT));
        }, this.#timeoutMs),
      };
      this.#queue.push(waiter);
    });
  }

  #releaser(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.#queue.shift();
      // Der Platz geht direkt an den Nächsten; `#active` bleibt dann gleich.
      if (next) next.admit();
      else this.#active--;
    };
  }
}

type ConnectCallback = (
  err: Error | undefined,
  client: pg.PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

/** `pg.Pool`, dessen Ausleihen (auch `pool.query` und Drizzle-Transaktionen) durch ein `FairGate` laufen. */
class GatedPool extends pg.Pool {
  readonly gate: FairGate;

  constructor(config: pg.PoolConfig, gate: FairGate) {
    super(config);
    this.gate = gate;
  }

  override connect(): Promise<pg.PoolClient>;
  override connect(callback: ConnectCallback): void;
  override connect(callback?: ConnectCallback): Promise<pg.PoolClient> | undefined {
    const p = this.#checkout();
    if (!callback) return p;
    p.then(
      (client) => {
        callback(undefined, client, (err?: unknown) => {
          client.release(err as Error | boolean | undefined);
        });
      },
      (err: unknown) => {
        callback(err as Error, undefined, () => undefined);
      },
    );
    return undefined;
  }

  async #checkout(): Promise<pg.PoolClient> {
    const free = await this.gate.acquire();
    let client: pg.PoolClient;
    try {
      client = await super.connect();
    } catch (err) {
      free();
      throw err;
    }
    const release = client.release.bind(client);
    client.release = (err?: Error | boolean) => {
      // Erst die Verbindung zurück in den Pool, dann den Platz freigeben: Der Nächste findet sie sofort.
      release(err);
      free();
    };
    return client;
  }
}

/** Verbindungspool mit festen Zeitlimits; die App verbindet sich ausschließlich mit dem Runtime-Benutzer. */
export function createDb(url: string, opts: PoolOptions = {}): Database {
  const max = opts.max ?? 10;
  const pool = new GatedPool(
    {
      connectionString: url,
      max,
      statement_timeout: opts.statementTimeoutMs ?? 5000,
      idle_in_transaction_session_timeout: 10_000,
      connectionTimeoutMillis: opts.connectionTimeoutMs ?? 5000,
      idleTimeoutMillis: 30_000,
      application_name: 'bidrix',
    },
    new FairGate(max, opts.queueTimeoutMs ?? DEFAULT_QUEUE_TIMEOUT_MS),
  );
  // Fehler ruhender Verbindungen (z. B. DB-Neustart) dürfen den Prozess nicht beenden.
  pool.on('error', () => undefined);
  const db = drizzle(pool, { schema });
  return {
    pool,
    db,
    async ping() {
      await pool.query('SELECT 1');
    },
    async close() {
      await pool.end();
    },
  };
}

export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
