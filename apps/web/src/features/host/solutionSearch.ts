import { fold, normalize, similarity } from '@bidrix/shared';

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
  /** Exakt oder (Wort-)Anfang. Ob Enter ihn ohne Auswahl übernimmt, entscheidet `autoTake`. */
  sure: boolean;
}

/** Ab dieser Ähnlichkeit zählt ein Tippfehler noch als Treffer (wie `fuzzyThreshold`-Untergrenze). */
const FUZZY_MIN = 0.6;
const EXACT = 3;
const SURE = 1.8;

function scoreForm(q: string, form: string): number {
  const f = fold(form);
  if (f === '') return 0;
  if (f === q) return EXACT;
  if (f.startsWith(q)) return 2 + q.length / f.length / 2;
  // Wortanfang innerhalb mehrteiliger Lösungen („Freistaat Bayern“ ← „bay“).
  if (
    normalize(form)
      .split(' ')
      .some((w) => fold(w).startsWith(q))
  )
    return SURE + q.length / f.length / 10;
  if (f.includes(q)) return 1.5 + q.length / f.length / 4;
  const sim = similarity(q, f);
  return sim >= FUZZY_MIN ? sim : 0;
}

/**
 * Live-Suche der Regie über die Lösungsliste (Text und Aliasse, gefaltet wie der Server-Abgleich): exakt vor
 * Anfang vor Wortanfang vor Teilstring vor Tippfehler. Aufgedeckte Lösungen bleiben sichtbar (für „schon genannt“),
 * stehen aber hinter allen verdeckten – außer bei exakter Übereinstimmung.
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
      hits.push({
        answerId: a.id,
        text: a.text,
        alias,
        revealed: revealed.has(a.id),
        score: best,
        sure: best >= SURE,
      });
  }
  // Exakter Treffer zuerst (auch aufgedeckt: dann ist es ein Duplikat), sonst verdeckte vor aufgedeckten.
  const tier = (h: SearchHit) => (h.score >= EXACT ? 0 : h.revealed ? 2 : 1);
  hits.sort((x, y) => tier(x) - tier(y) || y.score - x.score);
  return hits.slice(0, limit);
}

/** Mindestlänge der Eingabe, ab der ein Anfangstreffer ohne Auswahl übernommen wird. */
export const AUTO_TAKE_MIN = 3;

/**
 * Treffer, den Enter ohne ↓-Auswahl übernimmt: ein exakter (gefaltet gleich Text oder Alias) – oder der EINZIGE
 * sichere (Anfang/Wortanfang) bei mindestens drei Zeichen. Sonst keiner: Enter erfasst offen in den Eingang.
 */
export function autoTake(query: string, hits: readonly SearchHit[]): SearchHit | undefined {
  const exact = hits.find((h) => h.score >= EXACT);
  if (exact) return exact;
  const sure = hits.filter((h) => h.sure);
  return sure.length === 1 && fold(query).length >= AUTO_TAKE_MIN ? sure[0] : undefined;
}
