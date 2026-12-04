/** Anzeigeoptionen der Bühne aus der URL, z. B. `?transparent=1&hide=players,timer&sound=1&scale=0.9`. */

export const STAGE_ELEMENTS = ['players', 'timer', 'question', 'branding', 'scores', 'join'] as const;
export type StageElement = (typeof STAGE_ELEMENTS)[number];

export interface StageOptions {
  /** Transparenter Seitenhintergrund für OBS; die Tafel bleibt deckend. */
  transparent: boolean;
  hide: Set<StageElement>;
  /** Bietet einen Schalter für Soundeffekte an (Ton bleibt aus, bis jemand klickt). */
  sound: boolean;
  /** Zusätzlicher Zoom auf die eingepasste Bühne (0,5–1,5), z. B. für Sicherheitsränder. */
  scale: number;
}

const isElement = (v: string): v is StageElement => (STAGE_ELEMENTS as readonly string[]).includes(v);
const flag = (v: string | null) => v === '1' || v === 'true';

export function parseStageOptions(search: string): StageOptions {
  const q = new URLSearchParams(search);
  const hide = new Set<StageElement>();
  for (const part of (q.get('hide') ?? '').split(',')) {
    const name = part.trim().toLowerCase();
    if (isElement(name)) hide.add(name);
  }
  const raw = Number(q.get('scale') ?? '1');
  const scale = Number.isFinite(raw) && raw > 0 ? Math.min(1.5, Math.max(0.5, raw)) : 1;
  return { transparent: flag(q.get('transparent')), hide, sound: flag(q.get('sound')), scale };
}
