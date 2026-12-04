import { fold, similarity } from '@bidrix/shared';

export interface SearchableAnswer {
  id: string;
  text: string;
  aliases: string[];
}

export interface SearchHit {
  answerId: string;
  text: string;
  /** Treffer über einen Alias: welcher. */
  alias: string | null;
  revealed: boolean;
  score: number;
}

/** Ab dieser Ähnlichkeit zählt ein Tippfehler noch als Treffer (wie `fuzzyThreshold`-Untergrenze). */
const FUZZY_MIN = 0.6;

function scoreForm(q: string, form: string): number {
  const f = fold(form);
  if (f === '') return 0;
  if (f === q) return 3;
  if (f.startsWith(q)) return 2 + q.length / f.length / 2;
  if (f.includes(q)) return 1.5 + q.length / f.length / 4;
  const sim = similarity(q, f);
  return sim >= FUZZY_MIN ? sim : 0;
}

/**
 * Live-Suche der Regie über die Lösungsliste (Text und Aliasse, gefaltet wie der Server-Abgleich): exakt vor
 * Wortanfang vor Teilstring vor Tippfehler. Aufgedeckte Lösungen bleiben sichtbar (für „schon genannt“), stehen
 * aber hinter allen verdeckten – außer bei exakter Übereinstimmung.
 */
export function searchAnswers(
  query: string,
  answers: readonly SearchableAnswer[],
  revealed: ReadonlySet<string>,
  limit = 6,
): SearchHit[] {
  const q = fold(query);
  if (q === '') return [];
  const hits: SearchHit[] = [];
  for (const a of answers) {
    let best = scoreForm(q, a.text);
    let alias: string | null = null;
    for (const al of a.aliases) {
      const s = scoreForm(q, al);
      if (s > best) {
        best = s;
        alias = al;
      }
    }
    if (best > 0)
      hits.push({ answerId: a.id, text: a.text, alias, revealed: revealed.has(a.id), score: best });
  }
  // Exakter Treffer zuerst (auch aufgedeckt: dann ist es ein Duplikat), sonst verdeckte vor aufgedeckten.
  const tier = (h: SearchHit) => (h.score >= 3 ? 0 : h.revealed ? 2 : 1);
  hits.sort((x, y) => tier(x) - tier(y) || y.score - x.score);
  return hits.slice(0, limit);
}
