/**
 * Antworterkennung. Läuft ausschließlich serverseitig, weil sie die geheime Lösungsliste braucht.
 * Exakte Treffer (nach Normalisierung oder Faltung) werden dem Moderator vorausgewählt,
 * unscharfe Treffer erscheinen nur als Vorschläge – akzeptiert wird nie automatisch.
 */

export interface MatchCandidate {
  answerId: string;
  text: string;
  aliases: string[];
  revealed: boolean;
}

export interface MatchSuggestion {
  answerId: string;
  score: number;
  revealed: boolean;
}

export interface MatchResult {
  exact: { answerId: string; revealed: boolean } | null;
  suggestions: MatchSuggestion[];
}

export interface MatchOptions {
  fuzzyThreshold: number;
  maxSuggestions?: number;
}

const SEPARATORS = /[\p{P}\p{S}]+/gu;
const WHITESPACE = /\s+/gu;
const MARKS = /\p{M}+/gu;
const GERMAN: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

export function normalize(input: string): string {
  return input
    .normalize('NFKC')
    .toLocaleLowerCase('de')
    .replace(SEPARATORS, ' ')
    .replace(WHITESPACE, ' ')
    .trim();
}

export function fold(input: string): string {
  return normalize(input)
    .replace(/[äöüß]/gu, (ch) => GERMAN[ch] ?? ch)
    .normalize('NFD')
    .replace(MARKS, '')
    .replace(/ /gu, '');
}

/** Optimal-String-Alignment-Distanz (Damerau-Levenshtein mit Transpositionen benachbarter Zeichen). */
function osaDistance(a: string, b: string): number {
  const s = Array.from(a);
  const t = Array.from(b);
  const rows = s.length + 1;
  const cols = t.length + 1;
  const d: number[] = new Array<number>(rows * cols).fill(0);
  const at = (i: number, j: number): number => d[i * cols + j] ?? 0;
  for (let i = 0; i < rows; i++) d[i * cols] = i;
  for (let j = 0; j < cols; j++) d[j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      let v = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        v = Math.min(v, at(i - 2, j - 2) + 1);
      }
      d[i * cols + j] = v;
    }
  }
  return at(rows - 1, cols - 1);
}

export function similarity(a: string, b: string): number {
  const fa = fold(a);
  const fb = fold(b);
  const max = Math.max(Array.from(fa).length, Array.from(fb).length);
  if (max === 0) return 1;
  return 1 - osaDistance(fa, fb) / max;
}

export function matchAnswer(text: string, candidates: MatchCandidate[], opts: MatchOptions): MatchResult {
  const norm = normalize(text);
  if (norm === '') return { exact: null, suggestions: [] };
  const folded = fold(text);

  let exact: MatchResult['exact'] = null;
  const scored: MatchSuggestion[] = [];

  for (const c of candidates) {
    const forms = [c.text, ...c.aliases];
    const isExact = forms.some((f) => normalize(f) === norm || fold(f) === folded);
    if (isExact && exact === null) {
      exact = { answerId: c.answerId, revealed: c.revealed };
      continue;
    }
    const score = Math.max(...forms.map((f) => similarity(text, f)));
    if (score >= opts.fuzzyThreshold) {
      scored.push({ answerId: c.answerId, score, revealed: c.revealed });
    }
  }

  scored.sort((x, y) => y.score - x.score);
  return { exact, suggestions: scored.slice(0, opts.maxSuggestions ?? 3) };
}
