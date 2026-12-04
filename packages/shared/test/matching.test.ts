import { describe, expect, test } from 'vitest';
import { fold, matchAnswer, normalize, similarity, type MatchCandidate } from '../src/matching.ts';

const bayern: MatchCandidate = {
  answerId: 'by',
  text: 'Bayern',
  aliases: ['Freistaat Bayern'],
  revealed: false,
};
const berlin: MatchCandidate = { answerId: 'be', text: 'Berlin', aliases: [], revealed: false };
const bremen: MatchCandidate = { answerId: 'hb', text: 'Bremen', aliases: [], revealed: false };

describe('normalize', () => {
  test('trims, lowercases and turns hyphens into spaces', () => {
    expect(normalize('  Baden-Württemberg ')).toBe('baden württemberg');
  });
  test('collapses whitespace and applies NFKC', () => {
    expect(normalize('Ｂａｙｅｒｎ\t\n  Land')).toBe('bayern land');
  });
});

describe('fold', () => {
  test('removes separators and transliterates German letters', () => {
    expect(fold('Baden-Württemberg')).toBe('badenwuerttemberg');
    expect(fold('Thüringen')).toBe(fold('Thueringen'));
    expect(fold('Straße')).toBe(fold('strasse'));
  });
  test('strips other diacritics', () => {
    expect(fold('Côte d’Ivoire')).toBe('cotedivoire');
  });
});

describe('similarity', () => {
  test('is 1 for folded-equal strings and lower for typos', () => {
    expect(similarity('Thüringen', 'Thueringen')).toBe(1);
    expect(similarity('Bayren', 'Bayern')).toBeGreaterThanOrEqual(0.8);
    expect(similarity('Bremen', 'Berlin')).toBeLessThan(0.8);
  });
});

describe('matchAnswer', () => {
  test('finds exact alias matches regardless of case and spacing', () => {
    const r = matchAnswer('freistaat  bayern', [bayern, berlin], { fuzzyThreshold: 0.8 });
    expect(r.exact).toEqual({ answerId: 'by', revealed: false });
  });
  test('offers typos only as suggestions', () => {
    const r = matchAnswer('Bayren', [bayern, berlin, bremen], { fuzzyThreshold: 0.75 });
    expect(r.exact).toBeNull();
    expect(r.suggestions[0]?.answerId).toBe('by');
    expect(r.suggestions[0]?.score).toBeGreaterThanOrEqual(0.8);
  });
  test('does not suggest dissimilar answers', () => {
    const r = matchAnswer('Bremen', [berlin], { fuzzyThreshold: 0.8 });
    expect(r).toEqual({ exact: null, suggestions: [] });
  });
  test('flags duplicates via revealed', () => {
    const r = matchAnswer('Bayern', [{ ...bayern, revealed: true }], { fuzzyThreshold: 0.8 });
    expect(r.exact).toEqual({ answerId: 'by', revealed: true });
  });
  test('returns nothing for empty input', () => {
    expect(matchAnswer('   ', [bayern], { fuzzyThreshold: 0.5 })).toEqual({ exact: null, suggestions: [] });
  });
  test('limits suggestions and excludes the exact match', () => {
    const many: MatchCandidate[] = ['Bayern', 'Bayer', 'Bayern ', 'Baiern', 'Bayernn'].map((t, i) => ({
      answerId: `a${i}`,
      text: t,
      aliases: [],
      revealed: false,
    }));
    const r = matchAnswer('Bayern', many, { fuzzyThreshold: 0.5, maxSuggestions: 3 });
    expect(r.exact?.answerId).toBe('a0');
    expect(r.suggestions).toHaveLength(3);
    expect(r.suggestions.map((s) => s.answerId)).not.toContain('a0');
  });
});
