import { describe, expect, test } from 'vitest';
import { hasPollutionKeys } from '../src/realtime/guard.ts';

describe('hasPollutionKeys', () => {
  test('finds prototype keys at any depth, including arrays', () => {
    expect(hasPollutionKeys(JSON.parse('{"__proto__":{"x":1}}'))).toBe(true);
    expect(hasPollutionKeys(JSON.parse('{"a":[{"constructor":{"prototype":{}}}]}'))).toBe(true);
    expect(hasPollutionKeys({ a: 1, b: [{ c: 'd' }], e: null })).toBe(false);
    expect(hasPollutionKeys('__proto__')).toBe(false);
  });
});
