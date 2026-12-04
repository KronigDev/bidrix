import { describe, expect, test } from 'vitest';
import { MAX_BATCH, RoomQueue } from '../src/game/queue.ts';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let release: (() => void) | undefined;
  const promise = new Promise<void>((r) => {
    release = r;
  });
  return {
    promise,
    resolve: () => {
      release?.();
    },
  };
}

describe('RoomQueue', () => {
  test('runs tasks of one room strictly one after another', async () => {
    const q = new RoomQueue();
    const log: string[] = [];
    const gate = deferred();
    const a = q.run('r', async () => {
      log.push('a:start');
      await gate.promise;
      log.push('a:end');
    });
    const b = q.run('r', () => {
      log.push('b');
      return Promise.resolve();
    });
    await Promise.resolve();
    gate.resolve();
    await Promise.all([a, b]);
    expect(log).toEqual(['a:start', 'a:end', 'b']);
  });

  test('items that arrive while the room is busy share one runner call', async () => {
    const q = new RoomQueue();
    const gate = deferred();
    const busy = q.run('r', () => gate.promise);
    const calls: number[][] = [];
    const runner = (items: number[]) => {
      calls.push(items);
      return Promise.resolve(items.map((i) => i * 10));
    };
    const results = Promise.all([1, 2, 3].map((i) => q.batch('r', 'cmd', i, runner)));
    gate.resolve();
    await busy;
    expect(await results).toEqual([10, 20, 30]);
    expect(calls).toEqual([[1, 2, 3]]);
  });

  test('a plain task seals the open batch so the order stays as submitted', async () => {
    const q = new RoomQueue();
    const gate = deferred();
    const busy = q.run('r', () => gate.promise);
    const log: string[] = [];
    const runner = (items: string[]) => {
      log.push(items.join('+'));
      return Promise.resolve(items);
    };
    const a = q.batch('r', 'cmd', 'a', runner);
    const n = q.run('r', () => {
      log.push('notes');
      return Promise.resolve();
    });
    const b = q.batch('r', 'cmd', 'b', runner);
    gate.resolve();
    await Promise.all([busy, a, n, b]);
    expect(log).toEqual(['a', 'notes', 'b']);
  });

  test('a running batch takes no new items', async () => {
    const q = new RoomQueue();
    const gate = deferred();
    const calls: string[][] = [];
    const runner = async (items: string[]) => {
      calls.push(items);
      if (calls.length === 1) await gate.promise;
      return items;
    };
    const a = q.batch('r', 'cmd', 'a', runner);
    await new Promise((r) => setTimeout(r, 0));
    const b = q.batch('r', 'cmd', 'b', runner);
    gate.resolve();
    await Promise.all([a, b]);
    expect(calls).toEqual([['a'], ['b']]);
  });

  test('batches are capped', async () => {
    const q = new RoomQueue();
    const gate = deferred();
    const busy = q.run('r', () => gate.promise);
    const sizes: number[] = [];
    const runner = (items: number[]) => {
      sizes.push(items.length);
      return Promise.resolve(items);
    };
    const all = Promise.all(Array.from({ length: MAX_BATCH + 1 }, (_, i) => q.batch('r', 'cmd', i, runner)));
    gate.resolve();
    await busy;
    await all;
    expect(sizes).toEqual([MAX_BATCH, 1]);
  });

  test('rooms do not share batches and a failing runner rejects only its own batch', async () => {
    const q = new RoomQueue();
    const gate = deferred();
    const busyA = q.run('a', () => gate.promise);
    const busyB = q.run('b', () => gate.promise);
    const failing = () => Promise.reject(new Error('boom'));
    const ok = (items: string[]) => Promise.resolve(items);
    const a1 = q.batch('a', 'cmd', 'x', failing);
    const a2 = q.batch('a', 'cmd', 'y', failing);
    const b1 = q.batch('b', 'cmd', 'z', ok);
    gate.resolve();
    await Promise.all([busyA, busyB]);
    await expect(a1).rejects.toThrow('boom');
    await expect(a2).rejects.toThrow('boom');
    expect(await b1).toBe('z');
    expect(await q.run('a', () => Promise.resolve('after'))).toBe('after');
  });
});
