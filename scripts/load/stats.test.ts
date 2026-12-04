import { describe, expect, test } from 'vitest';
import { cpuPercent, parseArgs, percentile, summarize } from './stats.ts';

describe('percentile (nearest rank)', () => {
  test('empty input yields null', () => {
    expect(percentile([], 50)).toBeNull();
  });

  test('single value is every percentile', () => {
    expect(percentile([7], 50)).toBe(7);
    expect(percentile([7], 99)).toBe(7);
  });

  test('uses the nearest-rank method on sorted data', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 50)).toBe(50);
    expect(percentile(v, 95)).toBe(95);
    expect(percentile(v, 99)).toBe(99);
    expect(percentile(v, 100)).toBe(100);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 51)).toBe(3);
  });

  test('rejects out-of-range percentiles', () => {
    expect(() => percentile([1], 0)).toThrow();
    expect(() => percentile([1], 101)).toThrow();
  });
});

describe('summarize', () => {
  test('summarizes unsorted samples', () => {
    expect(summarize([5, 1, 3, 2, 4])).toEqual({
      count: 5,
      min: 1,
      mean: 3,
      p50: 3,
      p95: 5,
      p99: 5,
      max: 5,
    });
  });

  test('empty samples give zero count and null stats', () => {
    expect(summarize([])).toEqual({
      count: 0,
      min: null,
      mean: null,
      p50: null,
      p95: null,
      p99: null,
      max: null,
    });
  });

  test('rounds to two decimals and leaves the input untouched', () => {
    const input = [1.234, 0.111];
    const s = summarize(input);
    expect(s.mean).toBe(0.67);
    expect(input).toEqual([1.234, 0.111]);
  });
});

describe('cpuPercent', () => {
  test('is CPU time per wall time in percent of one core', () => {
    expect(cpuPercent(1000, 1250, 500)).toBe(50);
    expect(cpuPercent(0, 1000, 500)).toBe(200);
  });

  test('guards against zero or negative intervals', () => {
    expect(cpuPercent(0, 10, 0)).toBe(0);
    expect(cpuPercent(10, 5, 500)).toBe(0);
  });
});

describe('parseArgs', () => {
  test('defaults', () => {
    expect(parseArgs([])).toMatchObject({ rooms: 1, players: 4, rounds: 1, origin: null, port: 8095 });
  });

  test('reads numeric and string flags', () => {
    expect(
      parseArgs([
        '--rooms',
        '10',
        '--players',
        '6',
        '--rounds',
        '2',
        '--origin',
        'http://x:1',
        '--port',
        '9000',
      ]),
    ).toMatchObject({ rooms: 10, players: 6, rounds: 2, origin: 'http://x:1', port: 9000 });
  });

  test('rejects unknown flags and invalid numbers', () => {
    expect(() => parseArgs(['--nope', '1'])).toThrow(/nope/u);
    expect(() => parseArgs(['--rooms', 'zero'])).toThrow(/rooms/u);
    expect(() => parseArgs(['--players', '0'])).toThrow(/players/u);
  });
});
