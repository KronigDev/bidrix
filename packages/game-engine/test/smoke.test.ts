import { expect, test } from 'vitest';
import { VERSION } from '../src/index.ts';

test('exposes the package version', () => {
  expect(VERSION).toBe('0.1.0');
});
