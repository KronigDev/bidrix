import { and, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { getSettings } from '../admin/settings.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/pool.ts';
import {
  apiTokens,
  gameEvents,
  gameHistory,
  gameSessions,
  privateNotes,
  rooms,
  teamNotes,
  sessions,
  setupTokens,
} from '../db/schema.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const DEAD_TOKEN_DAYS = 30;

export interface RetentionReport {
  notes: number;
  teamNotes: number;
  events: number;
  history: number;
  sessions: number;
  setupTokens: number;
  apiTokens: number;
  rooms: number;
}

/** Datensparsamkeit: löscht private und alte Daten nach den Fristen der Instanzeinstellungen. */
export class RetentionService {
  readonly #db: Db;
  readonly #config: Config;

  constructor(deps: { db: Db; config: Config }) {
    this.#db = deps.db;
    this.#config = deps.config;
  }

  async run(now: number): Promise<RetentionReport> {
    const db = this.#db;
    const s = await getSettings(db, this.#config);
    const ended = (cutoff: Date) =>
      db
        .select({ id: gameSessions.id })
        .from(gameSessions)
        .where(
          and(
            ne(gameSessions.status, 'active'),
            isNotNull(gameSessions.finishedAt),
            lt(gameSessions.finishedAt, cutoff),
          ),
        );

    const notes = await db
      .delete(privateNotes)
      .where(inArray(privateNotes.gameId, ended(new Date(now - s.notesRetentionHours * HOUR))))
      .returning({ id: privateNotes.gameId });
    // Teamlisten sind ebenso private Spielerdaten und folgen derselben Frist.
    const teamLists = await db
      .delete(teamNotes)
      .where(inArray(teamNotes.gameId, ended(new Date(now - s.notesRetentionHours * HOUR))))
      .returning({ id: teamNotes.gameId });
    const events = await db
      .delete(gameEvents)
      .where(
        and(
          lt(gameEvents.createdAt, new Date(now - s.eventsRetentionDays * DAY)),
          inArray(
            gameEvents.gameId,
            db.select({ id: gameSessions.id }).from(gameSessions).where(ne(gameSessions.status, 'active')),
          ),
        ),
      )
      .returning({ id: gameEvents.id });
    const history = await db
      .delete(gameHistory)
      .where(lt(gameHistory.playedAt, new Date(now - s.historyRetentionDays * DAY)))
      .returning({ id: gameHistory.id });
    const idleCutoff = new Date(now - this.#config.sessionIdleHours * HOUR);
    const deadSessions = await db
      .delete(sessions)
      .where(or(lt(sessions.expiresAt, new Date(now)), lt(sessions.lastSeenAt, idleCutoff)))
      .returning({ id: sessions.id });
    const deadSetup = await db
      .delete(setupTokens)
      .where(or(lt(setupTokens.expiresAt, new Date(now)), isNotNull(setupTokens.usedAt)))
      .returning({ h: setupTokens.tokenHash });
    const tokenCutoff = new Date(now - DEAD_TOKEN_DAYS * DAY);
    const deadTokens = await db
      .delete(apiTokens)
      .where(or(lt(apiTokens.revokedAt, tokenCutoff), lt(apiTokens.expiresAt, tokenCutoff)))
      .returning({ id: apiTokens.id });
    // Geschlossene Räume samt Spieldaten (Spielstände, Ereignisse, Punkte, Antwortversuche, Teilnehmer) gelten als
    // Ereignisprotokoll: sie werden nach `eventsRetentionDays` ab dem Schließen gelöscht, nie früher.
    // Die Spielhistorie (game_history) ist davon unabhängig und folgt `historyRetentionDays`.
    const oldRooms = await db
      .delete(rooms)
      .where(
        and(
          sql`${rooms.status} = 'closed'`,
          lt(rooms.closedAt, new Date(now - s.eventsRetentionDays * DAY)),
          sql`not exists (select 1 from ${gameSessions} g where g.room_id = ${rooms.id} and g.status = 'active')`,
        ),
      )
      .returning({ id: rooms.id });

    return {
      notes: notes.length,
      teamNotes: teamLists.length,
      events: events.length,
      history: history.length,
      sessions: deadSessions.length,
      setupTokens: deadSetup.length,
      apiTokens: deadTokens.length,
      rooms: oldRooms.length,
    };
  }

  /** Stündlicher Lauf; Fehler werden protokolliert, nicht geworfen. */
  schedule(
    now: () => number,
    log: { error(obj: unknown, msg: string): void },
    intervalMs = HOUR,
  ): () => void {
    const tick = () => {
      this.run(now()).catch((err: unknown) => {
        log.error({ err }, 'retention run failed');
      });
    };
    const timer = setInterval(tick, intervalMs);
    timer.unref();
    tick();
    return () => {
      clearInterval(timer);
    };
  }
}
