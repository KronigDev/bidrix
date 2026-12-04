import { afterEach, describe, expect, test, vi } from 'vitest';
import { uuid } from '../src/lib/uuid.ts';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe('uuid', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('works without crypto.randomUUID (plain HTTP in the LAN is no secure context)', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const a = uuid();
    const b = uuid();
    expect(a).toMatch(V4);
    expect(b).toMatch(V4);
    expect(a).not.toBe(b);
  });
});
