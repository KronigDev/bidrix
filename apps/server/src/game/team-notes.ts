import { notesEditable, type GameState, type Phase } from '@bidrix/game-engine';
import { MAX_TEAM_NOTE_ITEMS, TeamNoteOpSchema, type TeamNoteOp, type TeamNotesState } from '@bidrix/shared';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Executor } from '../db/pool.ts';
import { gameSessions, teamNotes } from '../db/schema.ts';

/**
 * Gemeinsame Antwortliste eines Teams je Spiel. Lesen und Schreiben nur für Mitglieder des Teams (laut aktuellem
 * Spielzustand); Moderator, Zuschauer, Präsentation und andere Teams erhalten sie nie. Operationen werden je Liste
 * serialisiert (`SELECT … FOR UPDATE`), die Server-Reihenfolge entscheidet (Last-Write-Wins je Eintrag).
 */
export type TeamNoteItem = TeamNotesState['items'][number];

const ItemsSchema = z
  .array(
    z.strictObject({
      id: z.uuid(),
      text: z.string().min(1).max(120),
      used: z.boolean(),
      byPlayerId: z.string().min(1).max(64),
    }),
  )
  .max(MAX_TEAM_NOTE_ITEMS);

export type TeamNotesError = 'NOT_FOUND' | 'FORBIDDEN' | 'NOTES_LOCKED' | 'INVALID_PAYLOAD' | 'NOTES_FULL';
export type TeamNotesResult = { ok: true; state: TeamNotesState } | { ok: false; error: TeamNotesError };

/** Nach der Überlegungszeit bleibt bei gesperrten Listen das Abhaken erlaubt. */
const TOGGLE_WHILE_LOCKED: readonly Phase[] = ['bidding', 'proving', 'round_resolution', 'standings'];

function parseItems(raw: unknown): TeamNoteItem[] {
  const r = ItemsSchema.safeParse(raw);
  return r.success ? r.data : [];
}

function effectivePhase(s: GameState): Phase {
  return s.phase === 'paused' ? (s.paused?.resumePhase ?? s.phase) : s.phase;
}

/** Teamlisten gibt es nur im Teammodus und nicht mit `listMode: 'private_only'`. */
export function teamListsEnabled(s: GameState): boolean {
  return s.config.teamMode === 'teams' && s.config.listMode !== 'private_only';
}

/** Wendet eine Operation an; `null` = keine Änderung (z. B. Entfernen eines bereits entfernten Eintrags). */
function applyOp(
  items: TeamNoteItem[],
  op: TeamNoteOp,
  playerId: string,
): TeamNoteItem[] | null | TeamNotesError {
  const index = items.findIndex((i) => i.id === op.id);
  switch (op.kind) {
    case 'add': {
      if (index >= 0) return 'INVALID_PAYLOAD';
      if (items.length >= MAX_TEAM_NOTE_ITEMS) return 'NOTES_FULL';
      const item: TeamNoteItem = { id: op.id, text: op.text, used: false, byPlayerId: playerId };
      // Ein inzwischen entfernter Bezugseintrag hängt den neuen Eintrag ans Ende.
      const after = op.afterId === undefined ? -1 : items.findIndex((i) => i.id === op.afterId);
      if (op.afterId === undefined || after < 0) return [...items, item];
      return [...items.slice(0, after + 1), item, ...items.slice(after + 1)];
    }
    case 'remove':
      return index < 0 ? null : items.filter((i) => i.id !== op.id);
    case 'edit':
    case 'toggleUsed':
    case 'move': {
      const current = items[index];
      if (!current) return 'NOT_FOUND';
      if (op.kind === 'edit') return items.map((i) => (i.id === op.id ? { ...i, text: op.text } : i));
      if (op.kind === 'toggleUsed') return items.map((i) => (i.id === op.id ? { ...i, used: !i.used } : i));
      const rest = items.filter((i) => i.id !== op.id);
      const to = Math.min(op.toIndex, rest.length);
      return [...rest.slice(0, to), current, ...rest.slice(to)];
    }
  }
}

/** Legt die Zeile bei Bedarf an und sperrt sie für diese Transaktion. */
async function lockRow(
  tx: Executor,
  teamId: string,
  gameId: string,
): Promise<{ items: TeamNoteItem[]; version: number }> {
  await tx.insert(teamNotes).values({ teamId, gameId }).onConflictDoNothing();
  const [row] = await tx
    .select({ items: teamNotes.items, version: teamNotes.version })
    .from(teamNotes)
    .where(and(eq(teamNotes.teamId, teamId), eq(teamNotes.gameId, gameId)))
    .for('update');
  return { items: parseItems(row?.items), version: row?.version ?? 0 };
}

async function write(
  tx: Executor,
  teamId: string,
  gameId: string,
  items: TeamNoteItem[],
  version: number,
): Promise<void> {
  await tx
    .update(teamNotes)
    .set({ items, version, updatedAt: new Date() })
    .where(and(eq(teamNotes.teamId, teamId), eq(teamNotes.gameId, gameId)));
}

/** Hakt einen Eintrag der Teamliste ab (Beweis aus der Liste wurde als richtig/doppelt gewertet). */
export async function markTeamNoteUsed(
  tx: Executor,
  gameId: string,
  teamId: string,
  itemId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ items: teamNotes.items, version: teamNotes.version })
    .from(teamNotes)
    .where(and(eq(teamNotes.teamId, teamId), eq(teamNotes.gameId, gameId)))
    .for('update');
  if (!row) return false;
  const items = parseItems(row.items);
  if (!items.some((i) => i.id === itemId && !i.used)) return false;
  await write(
    tx,
    teamId,
    gameId,
    items.map((i) => (i.id === itemId ? { ...i, used: true } : i)),
    row.version + 1,
  );
  return true;
}

/** Neue Runde = neue Frage: Teamlisten des Spiels werden geleert (Version steigt, damit Clients ordnen können). */
export async function resetTeamNotes(tx: Executor, gameId: string): Promise<void> {
  await tx
    .update(teamNotes)
    .set({ items: sql`'[]'::jsonb`, version: sql`${teamNotes.version} + 1`, updatedAt: new Date() })
    .where(and(eq(teamNotes.gameId, gameId), sql`jsonb_array_length(${teamNotes.items}) > 0`));
}

export class TeamNotesService {
  readonly #db: Db;

  constructor(deps: { db: Db }) {
    this.#db = deps.db;
  }

  /**
   * Liest Spiel (geteilte Sperre: wartet auf laufende Spielkommandos) und prüft, dass `playerId` laut aktuellem
   * Zustand Mitglied von `teamId` ist.
   */
  async #member(
    tx: Executor,
    gameId: string,
    teamId: string,
    playerId: string,
  ): Promise<GameState | TeamNotesError> {
    const [game] = await tx
      .select({ state: gameSessions.state })
      .from(gameSessions)
      .where(and(eq(gameSessions.id, gameId), eq(gameSessions.status, 'active')))
      .for('share');
    if (!game) return 'NOT_FOUND';
    const state = game.state as GameState;
    if (!state.sides.some((x) => x.id === teamId)) return 'NOT_FOUND';
    const member = state.players.some((p) => p.id === playerId && !p.removed && p.sideId === teamId);
    if (!member || !teamListsEnabled(state)) return 'FORBIDDEN';
    return state;
  }

  /** Aktuelle Teamliste für ein Mitglied. */
  async get(gameId: string, teamId: string, playerId: string): Promise<TeamNotesResult> {
    return this.#db.transaction(async (tx) => {
      const state = await this.#member(tx, gameId, teamId, playerId);
      if (typeof state === 'string') return { ok: false, error: state };
      const [row] = await tx
        .select({ items: teamNotes.items, version: teamNotes.version })
        .from(teamNotes)
        .where(and(eq(teamNotes.teamId, teamId), eq(teamNotes.gameId, gameId)));
      return { ok: true, state: { teamId, version: row?.version ?? 0, items: parseItems(row?.items) } };
    });
  }

  /**
   * Aktuelle Teamliste ohne Mitgliedsprüfung – nur für den Versand an den Socket-Raum `team:<teamId>`, dessen
   * Mitglieder der Realtime-Hub aus dem Spielzustand pflegt. Nie an andere Empfänger weitergeben.
   */
  async read(gameId: string, teamId: string): Promise<TeamNotesState> {
    const [row] = await this.#db
      .select({ items: teamNotes.items, version: teamNotes.version })
      .from(teamNotes)
      .where(and(eq(teamNotes.teamId, teamId), eq(teamNotes.gameId, gameId)));
    return { teamId, version: row?.version ?? 0, items: parseItems(row?.items) };
  }

  /** Wendet eine Operation eines Mitglieds an: Transaktion, Zeilensperre, Mitgliedschaft und Sperrzustand. */
  async apply(gameId: string, teamId: string, playerId: string, rawOp: unknown): Promise<TeamNotesResult> {
    const parsed = TeamNoteOpSchema.safeParse(rawOp);
    if (!parsed.success) return { ok: false, error: 'INVALID_PAYLOAD' };
    const op = parsed.data;
    return this.#db.transaction(async (tx) => {
      const state = await this.#member(tx, gameId, teamId, playerId);
      if (typeof state === 'string') return { ok: false, error: state };
      if (!notesEditable(state, 'team')) {
        const toggleOnly = op.kind === 'toggleUsed' && TOGGLE_WHILE_LOCKED.includes(effectivePhase(state));
        if (!toggleOnly) return { ok: false, error: 'NOTES_LOCKED' };
      }
      const current = await lockRow(tx, teamId, gameId);
      const next = applyOp(current.items, op, playerId);
      if (typeof next === 'string') return { ok: false, error: next };
      if (next === null) return { ok: true, state: { teamId, ...current } };
      const version = current.version + 1;
      await write(tx, teamId, gameId, next, version);
      return { ok: true, state: { teamId, version, items: next } };
    });
  }
}
