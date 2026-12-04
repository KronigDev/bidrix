import type { TeamNoteOp, TeamNotesAck, TeamNotesOpPayload, TeamNotesState } from '@bidrix/shared';

/**
 * Gemeinsame Teamliste im Client. Der Server ist Quelle der Wahrheit und schickt je Änderung den Gesamtzustand
 * (`team-notes:state`, `version` steigt); eigene Operationen erscheinen sofort (optimistisch) und werden durch den
 * bestätigten Zustand ersetzt.
 *
 * Regeln (vom Server vorgegeben):
 * - Je Team gilt nur der Zustand mit der höchsten `version`; ältere oder gleich alte werden verworfen.
 * - Zustände eines Teams, das nicht die aktuelle Seite des Spielers ist, werden verworfen.
 * - Teamwechsel (oder neues Spiel): Liste und offene Operationen verfallen; der Server schickt die neue Liste.
 */
export type TeamNoteItem = TeamNotesState['items'][number];

export interface PendingOp {
  opId: number;
  op: TeamNoteOp;
  /** Abhaken: gewünschter Zielwert, damit die optimistische Anzeige idempotent bleibt. */
  used?: boolean;
}

export interface TeamNotesModel {
  gameId: string | null;
  /** Aktuelle Seite des Spielers, falls Teamlisten aktiv sind; sonst `null`. */
  teamId: string | null;
  /** Höchster bestätigter Zustand des aktuellen Teams. */
  base: TeamNotesState | null;
  /** Gesendete, noch unbestätigte Operationen in Sendereihenfolge. */
  queue: PendingOp[];
}

export const EMPTY_TEAM_NOTES: TeamNotesModel = { gameId: null, teamId: null, base: null, queue: [] };

export function scopeTo(m: TeamNotesModel, gameId: string | null, teamId: string | null): TeamNotesModel {
  if (m.gameId === gameId && m.teamId === teamId) return m;
  return { gameId, teamId, base: null, queue: [] };
}

export function receiveState(m: TeamNotesModel, s: TeamNotesState): TeamNotesModel {
  if (m.teamId === null || s.teamId !== m.teamId) return m;
  if (m.base && s.version <= m.base.version) return m;
  return { ...m, base: s };
}

export function enqueue(m: TeamNotesModel, p: PendingOp): TeamNotesModel {
  return m.teamId === null ? m : { ...m, queue: [...m.queue, p] };
}

/** Bestätigung (mit Zustand) oder Ablehnung (`null` → die Operation fällt weg, die Anzeige rollt zurück). */
export function settle(m: TeamNotesModel, opId: number, s: TeamNotesState | null): TeamNotesModel {
  const queue = m.queue.filter((p) => p.opId !== opId);
  const next = queue.length === m.queue.length ? m : { ...m, queue };
  return s ? receiveState(next, s) : next;
}

/** Wendet eine Operation lokal an – idempotent, falls der Server sie schon enthält. */
function applyLocal(items: TeamNoteItem[], p: PendingOp, playerId: string): TeamNoteItem[] {
  const { op } = p;
  const index = items.findIndex((i) => i.id === op.id);
  switch (op.kind) {
    case 'add': {
      if (index >= 0) return items;
      const item: TeamNoteItem = { id: op.id, text: op.text, used: false, byPlayerId: playerId };
      const after = op.afterId === undefined ? -1 : items.findIndex((i) => i.id === op.afterId);
      if (after < 0) return [...items, item];
      return [...items.slice(0, after + 1), item, ...items.slice(after + 1)];
    }
    case 'remove':
      return index < 0 ? items : items.filter((i) => i.id !== op.id);
    case 'edit':
      return items.map((i) => (i.id === op.id ? { ...i, text: op.text } : i));
    case 'toggleUsed':
      return items.map((i) => (i.id === op.id ? { ...i, used: p.used ?? !i.used } : i));
    case 'move': {
      const current = items[index];
      if (!current) return items;
      const rest = items.filter((i) => i.id !== op.id);
      const to = Math.min(op.toIndex, rest.length);
      return [...rest.slice(0, to), current, ...rest.slice(to)];
    }
  }
}

export function displayItems(m: TeamNotesModel, playerId: string): TeamNoteItem[] {
  if (m.teamId === null) return [];
  return m.queue.reduce((items, p) => applyLocal(items, p, playerId), m.base?.items ?? []);
}

export interface TeamNotesSnapshot {
  teamId: string | null;
  items: TeamNoteItem[];
  /** Version des bestätigten Zustands; `null` = noch keiner angekommen. */
  version: number | null;
  /** Unbestätigte eigene Operationen. */
  pending: number;
}

type Send = (payload: TeamNotesOpPayload) => Promise<TeamNotesAck>;

/** Beobachtbarer Speicher um das Modell – vom Spiel-Client gefüttert, von React gelesen. */
export class TeamNotesStore {
  #m: TeamNotesModel = EMPTY_TEAM_NOTES;
  #playerId = '';
  #seq = 0;
  readonly #send: Send;
  readonly #subs = new Set<() => void>();
  #snap: TeamNotesSnapshot = { teamId: null, items: [], version: null, pending: 0 };

  constructor(send: Send) {
    this.#send = send;
  }

  setPlayer(playerId: string): void {
    this.#playerId = playerId;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.#subs.add(fn);
    return () => {
      this.#subs.delete(fn);
    };
  };

  getSnapshot = (): TeamNotesSnapshot => this.#snap;

  #set(m: TeamNotesModel): void {
    if (m === this.#m) return;
    this.#m = m;
    this.#snap = {
      teamId: m.teamId,
      items: displayItems(m, this.#playerId),
      version: m.base?.version ?? null,
      pending: m.queue.length,
    };
    for (const fn of this.#subs) fn();
  }

  scope(gameId: string | null, teamId: string | null): void {
    this.#set(scopeTo(this.#m, gameId, teamId));
  }

  receive(s: TeamNotesState): void {
    this.#set(receiveState(this.#m, s));
  }

  /**
   * Optimistisch anwenden, senden, mit der Antwort abgleichen. `teamId`: das Team, für das die Operation gedacht war
   * (beim Auslösen festgehalten). Hat der Spieler inzwischen das Team gewechselt, wird sie verworfen (`null`) – sie darf
   * nie in der Liste des neuen Teams landen. Abgelehnte oder unbeantwortete Operationen fallen aus der Warteschlange.
   */
  async apply(op: TeamNoteOp, teamId: string | null = this.#m.teamId): Promise<TeamNotesAck | null> {
    if (teamId === null || this.#m.teamId === null) return { ok: false, error: 'FORBIDDEN' };
    if (teamId !== this.#m.teamId) return null;
    const opId = ++this.#seq;
    const used =
      op.kind === 'toggleUsed' ? !(this.#snap.items.find((i) => i.id === op.id)?.used ?? false) : undefined;
    this.#set(enqueue(this.#m, used === undefined ? { opId, op } : { opId, op, used }));
    let ack: TeamNotesAck;
    try {
      ack = await this.#send({ teamId, op });
    } catch {
      ack = { ok: false, error: 'UNKNOWN' };
    }
    this.#set(settle(this.#m, opId, ack.ok ? ack.state : null));
    return ack;
  }
}
