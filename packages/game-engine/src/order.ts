import type { Ctx, GameState } from './types.ts';
import { eligible } from './util.ts';

/** Reihenfolge der Antwortphase für die aktuelle Runde. */
export function computeTurnOrder(s: GameState, ctx: Ctx): string[] {
  const ok = new Set(eligible(s).map((p) => p.id));
  const base = s.players.filter((p) => ok.has(p.id));
  const roundIndex = s.round?.index ?? 0;
  switch (s.config.turnOrder) {
    case 'join':
      return [...base].sort((a, b) => a.joinOrder - b.joinOrder).map((p) => p.id);
    case 'manual':
      return base.map((p) => p.id);
    case 'rotate': {
      const ids = base.map((p) => p.id);
      if (ids.length === 0) return ids;
      const k = roundIndex % ids.length;
      return [...ids.slice(k), ...ids.slice(0, k)];
    }
    case 'score':
      return base
        .map((p, i) => ({ p, i }))
        .sort((a, b) => a.p.score - b.p.score || a.i - b.i)
        .map(({ p }) => p.id);
    case 'random': {
      const ids = base.map((p) => p.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(ctx.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
      }
      return ids;
    }
  }
}

/** Nächster berechtigter Spieler nach `fromId` (zyklisch); kann `fromId` selbst sein, wenn er allein übrig ist. */
export function nextEligiblePlayer(s: GameState, fromId: string | null): string | null {
  const ok = new Set(eligible(s).map((p) => p.id));
  const order = s.round?.order ?? [];
  const seq = [...order, ...s.players.map((p) => p.id).filter((id) => !order.includes(id))];
  if (seq.length === 0) return null;
  const start = fromId === null ? -1 : seq.indexOf(fromId);
  for (let k = 1; k <= seq.length; k++) {
    const cand = seq[(((start + k) % seq.length) + seq.length) % seq.length];
    if (cand !== undefined && ok.has(cand)) return cand;
  }
  return null;
}
