/**
 * Übersetzungen liegen je Bereich in `locales/<lang>/<bereich>.json` und werden hier flach zusammengeführt.
 * Jeder Bereich besitzt eigene Top-Level-Schlüssel; doppelte Schlüssel sind ein Fehler.
 */
type Dict = Record<string, unknown>;

const files = import.meta.glob<Dict>('../locales/*/*.json', { eager: true, import: 'default' });

function build(lang: string): Dict {
  const out: Dict = {};
  for (const [path, dict] of Object.entries(files)) {
    if (!path.includes(`/locales/${lang}/`)) continue;
    for (const [k, v] of Object.entries(dict)) {
      if (k in out) throw new Error(`Doppelter Übersetzungsschlüssel ${k} in ${path}`);
      out[k] = v;
    }
  }
  return out;
}

export const de = build('de');
export const en = build('en');
