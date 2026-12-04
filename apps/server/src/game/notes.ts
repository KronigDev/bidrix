import { notesEditable, type DomainEvent, type GameState } from '@bidrix/game-engine';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Executor } from '../db/pool.ts';
import { gameSessions, privateNotes } from '../db/schema.ts';
import { RoomQueue } from './queue.ts';
import type { GameService } from './service.ts';
import { markTeamNoteUsed, resetTeamNotes } from './team-notes.ts';

/**
 * Private Antwortlisten der Spieler. Nur der Eigentümer liest und schreibt sie;
 * Moderator, Zuschauer und Präsentation erhalten sie nie.
 */
export const NOTES_MAX = 200;
export const NoteItemSchema = z.strictObject({
  id: z.uuid(),
  text: z.string().trim().min(1).max(200),
  used: z.boolean(),
});
export type NoteItem = z.infer<typeof NoteItemSchema>;
const NotesSchema = z.array(NoteItemSchema).max(NOTES_MAX);

export type NotesResult =
  { ok: true; items: NoteItem[] } | { ok: false; error: 'NOTES_LOCKED' | 'INVALID_PAYLOAD' | 'NOT_FOUND' };

function sameContent(a: NoteItem[], b: NoteItem[]): boolean {
  return a.length === b.length && a.every((x, i) => x.id === b[i]?.id && x.text === b[i].text);
}

async function load(db: Executor, participantId: string, gameId: string): Promise<NoteItem[]> {
  const [row] = await db
    .select({ items: privateNotes.items })
    .from(privateNotes)
    .where(and(eq(privateNotes.participantId, participantId), eq(privateNotes.gameId, gameId)));
  const parsed = NotesSchema.safeParse(row?.items ?? []);
  return parsed.success ? parsed.data : [];
}

async function save(db: Executor, participantId: string, gameId: string, items: NoteItem[]): Promise<void> {
  await db
    .insert(privateNotes)
    .values({ participantId, gameId, items, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [privateNotes.participantId, privateNotes.gameId],
      set: { items, updatedAt: new Date() },
    });
}

/**
 * Markiert Listeneinträge als benutzt, deren Beweisversuch in diesem Schritt als richtig oder doppelt gewertet wurde:
 * zuerst in der privaten Liste des Einreichenden, sonst in der Teamliste seiner Seite (Teammodus).
 */
export async function markNotesUsed(
  tx: Executor,
  gameId: string,
  before: GameState,
  after: GameState,
): Promise<void> {
  const prev = new Map((before.round?.proving?.attempts ?? []).map((a) => [a.id, a.verdict]));
  for (const a of after.round?.proving?.attempts ?? []) {
    if (!a.noteItemId || !a.playerId || (a.verdict !== 'correct' && a.verdict !== 'duplicate')) continue;
    if (prev.get(a.id) === a.verdict) continue;
    const items = await load(tx, a.playerId, gameId);
    if (items.some((i) => i.id === a.noteItemId)) {
      if (!items.some((i) => i.id === a.noteItemId && !i.used)) continue;
      await save(
        tx,
        a.playerId,
        gameId,
        items.map((i) => (i.id === a.noteItemId ? { ...i, used: true } : i)),
      );
    } else if (after.config.teamMode === 'teams') {
      await markTeamNoteUsed(tx, gameId, a.sideId, a.noteItemId);
    }
  }
}

/**
 * Neue Runde = neue Frage: private Listen und Teamlisten des Spiels werden beim Rundenstart geleert (in derselben
 * Transaktion). Maßgeblich ist das Kommando `round.intro` (Ereignis `round.intro`), nicht der Phasenwechsel: Ein
 * Fortsetzen nach einer Pause oder ein Undo zurück in `round_intro` beginnt keine neue Runde.
 */
export async function resetNotesOnNewRound(
  tx: Executor,
  gameId: string,
  events: readonly DomainEvent[],
): Promise<void> {
  if (!events.some((e) => e.type === 'round.intro')) return;
  await tx.delete(privateNotes).where(eq(privateNotes.gameId, gameId));
  await resetTeamNotes(tx, gameId);
}

const FULLY_LOCKED = new Set(['lobby', 'finished', 'aborted']);

/** Ganz gesperrt (auch kein Abhaken): Lobby, Spielende oder private Listen abgeschaltet (`team_only`). */
function fullyLocked(state: GameState): boolean {
  return FULLY_LOCKED.has(state.phase) || state.config.listMode === 'team_only';
}

export class NotesService {
  readonly #db: Db;
  readonly #games: GameService;
  /** Speichervorgänge eines Spielers laufen der Reihe nach (sonst könnte ein älterer Stand gewinnen). */
  readonly #ordered = new RoomQueue();
  /** Gleichzeitige Speichervorgänge verschiedener Spieler eines Raums gehen gemeinsam in eine Anweisung. */
  readonly #rooms = new RoomQueue();

  constructor(deps: { db: Db; games: GameService }) {
    this.#db = deps.db;
    this.#games = deps.games;
  }

  /** Eigene Liste im aktiven Spiel des Raums – eine Abfrage. */
  async get(roomId: string, participantId: string): Promise<NoteItem[]> {
    const r = await this.#db.execute<{ items: unknown }>(sql`
      select n.items from ${gameSessions} g
      left join ${privateNotes} n on n.game_id = g.id and n.participant_id = ${participantId}::uuid
      where g.room_id = ${roomId}::uuid and g.status = 'active'
      limit 1`);
    const parsed = NotesSchema.safeParse(r.rows[0]?.items ?? []);
    return parsed.success ? parsed.data : [];
  }

  /** Schreibt die Liste; bei gesperrten Listen ist nur das Umschalten von `used` erlaubt. */
  async update(roomId: string, participantId: string, raw: unknown): Promise<NotesResult> {
    const parsed = NotesSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'INVALID_PAYLOAD' };
    const items = parsed.data;
    return this.#ordered.run(participantId, async () => {
      const written = await this.#rooms.batch(roomId, 'notes', { participantId, items }, (batch) =>
        this.#saveIfCurrent(roomId, batch),
      );
      if (written) return { ok: true, items } as const;
      // Kein oder veralteter Zwischenstand: wie bisher in der Raum-Warteschlange, mit einer Verbindung.
      return this.#games.queue.run(roomId, () =>
        this.#db.transaction((tx) => this.#saveChecked(tx, roomId, participantId, items)),
      );
    });
  }

  /**
   * Normalfall mit einer einzigen Anweisung für alle gerade wartenden Spieler des Raums und ohne
   * Raum-Warteschlange: Die Entscheidung fällt anhand des zuletzt bestätigten Spielstands im Speicher, und dieselbe
   * Anweisung schreibt nur, wenn die Datenbank noch genau diese Version hat. `FOR SHARE` wartet auf eine laufende
   * Spieltransaktion (die `FOR UPDATE` hält); danach prüft PostgreSQL die Bedingung gegen die neue Zeile, eine
   * inzwischen erhöhte Version schreibt also nichts. Liefert je Eintrag, ob geschrieben wurde – sonst entscheidet
   * der vollständige Weg. Jeder Spieler kommt je Bündel höchstens einmal vor (`#ordered`).
   */
  async #saveIfCurrent(
    roomId: string,
    batch: { participantId: string; items: NoteItem[] }[],
  ): Promise<boolean[]> {
    const game = this.#games.peek(roomId);
    if (!game) return batch.map(() => false);
    const state = game.state;
    const editable = notesEditable(state, 'private');
    if (!editable && fullyLocked(state)) return batch.map(() => false);
    const allowed = batch.filter((b) => state.players.some((p) => p.id === b.participantId && !p.removed));
    if (allowed.length === 0) return batch.map(() => false);
    const rows = allowed.map(
      (b) =>
        sql`(${b.participantId}::uuid, ${JSON.stringify(b.items)}::jsonb, ${JSON.stringify(b.items.map((i) => [i.id, i.text]))}::jsonb)`,
    );
    const r = await this.#db.execute<{ participant_id: string }>(sql`
      insert into ${privateNotes} (participant_id, game_id, items, updated_at)
      select v.pid, g.id, v.items, ${new Date()}
      from ${gameSessions} g, (values ${sql.join(rows, sql`, `)}) as v(pid, items, shape)
      where g.id = ${game.id}::uuid and g.room_id = ${roomId}::uuid and g.status = 'active'
        and g.version = ${state.version}::int
        and (${editable}::boolean or coalesce((
          select jsonb_agg(jsonb_build_array(e->>'id', e->>'text') order by x.ord)
          from ${privateNotes} n, jsonb_array_elements(n.items) with ordinality as x(e, ord)
          where n.participant_id = v.pid and n.game_id = g.id), '[]'::jsonb) = v.shape)
      for share of g
      on conflict (participant_id, game_id) do update set items = excluded.items, updated_at = excluded.updated_at
      returning participant_id`);
    const written = new Set(r.rows.map((row) => row.participant_id));
    return batch.map((b) => written.has(b.participantId));
  }

  async #saveChecked(
    tx: Executor,
    roomId: string,
    participantId: string,
    items: NoteItem[],
  ): Promise<NotesResult> {
    const game = await this.#games.active(roomId, tx);
    if (!game || !game.state.players.some((p) => p.id === participantId && !p.removed)) {
      return { ok: false, error: 'NOT_FOUND' };
    }
    if (!notesEditable(game.state, 'private')) {
      if (fullyLocked(game.state)) return { ok: false, error: 'NOTES_LOCKED' };
      const current = await load(tx, participantId, game.id);
      if (!sameContent(current, items)) return { ok: false, error: 'NOTES_LOCKED' };
    }
    await save(tx, participantId, game.id, items);
    return { ok: true, items };
  }
}
