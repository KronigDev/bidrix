import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { createDb, FairGate, QUEUE_TIMEOUT } from '../src/db/pool.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';

describe('fair gate', () => {
  test('admits up to the limit and then strictly in arrival order', async () => {
    const gate = new FairGate(2, 10_000);
    const order: number[] = [];
    const first = await gate.acquire();
    const second = await gate.acquire();
    const waiting = [3, 4, 5].map((n) =>
      gate.acquire().then((release) => {
        order.push(n);
        return release;
      }),
    );
    expect(gate.waiting).toBe(3);
    first();
    second();
    const releases = await Promise.all(waiting.slice(0, 2));
    expect(order).toEqual([3, 4]);
    releases[0]?.();
    await waiting[2];
    expect(order).toEqual([3, 4, 5]);
  });

  test('releasing twice frees only one slot', async () => {
    const gate = new FairGate(1, 10_000);
    const release = await gate.acquire();
    release();
    release();
    await gate.acquire();
    let second = false;
    void gate.acquire().then(() => {
      second = true;
    });
    await Promise.resolve();
    expect(second).toBe(false);
  });

  test('gives up only after the overall wait limit', async () => {
    vi.useFakeTimers();
    try {
      const gate = new FairGate(1, 15_000);
      await gate.acquire();
      const waiter = gate.acquire();
      const outcome = waiter.then(
        () => 'admitted',
        (e: unknown) => (e as Error).message,
      );
      await vi.advanceTimersByTimeAsync(14_000);
      expect(gate.waiting).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await outcome).toBe(QUEUE_TIMEOUT);
      expect(gate.waiting).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('gated pool', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t.drop();
  });

  test('more concurrent transactions than connections wait instead of failing on the connect timeout', async () => {
    // Ohne Warteschlange scheiterten hier alle, die länger als 300 ms auf eine der zwei Verbindungen warten.
    const db = createDb(t.url, { max: 2, connectionTimeoutMs: 300, queueTimeoutMs: 10_000 });
    try {
      // Beide Verbindungen vorab aufbauen: geprüft wird nur das Warten auf eine freie, nicht der Aufbau.
      await Promise.all([db.pool.query('select 1'), db.pool.query('select 1')]);
      const results = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          db.db.transaction(async (tx) => {
            await tx.execute('select pg_sleep(0.1)');
            return i;
          }),
        ),
      );
      expect(results).toEqual(Array.from({ length: 12 }, (_, i) => i));
      const plain = await Promise.all(
        Array.from({ length: 8 }, () => db.pool.query('select pg_sleep(0.05)')),
      );
      expect(plain).toHaveLength(8);
      expect(db.pool.totalCount).toBeLessThanOrEqual(2);
    } finally {
      await db.close();
    }
  });

  test('a failed query still returns its connection and its slot', async () => {
    const db = createDb(t.url, { max: 1, queueTimeoutMs: 2_000 });
    try {
      await expect(db.pool.query('select * from no_such_table')).rejects.toBeTruthy();
      await expect(db.db.transaction(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
      expect((await db.pool.query<{ n: number }>('select 1 as n')).rows[0]?.n).toBe(1);
    } finally {
      await db.close();
    }
  });
});
