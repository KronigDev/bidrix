import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAuth, requireUser } from '../auth/guards.ts';
import type { Db } from '../db/pool.ts';
import { gameHistory, users } from '../db/schema.ts';
import { parseBody } from '../http/validate.ts';

export const HistoryQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Gemeinsame Projektion für `/api/history` und `/api/admin/history` – keine privaten Spielerdaten. */
export const historyItem = {
  id: gameHistory.id,
  roomName: gameHistory.roomName,
  questionSetTitle: gameHistory.questionSetTitle,
  playedAt: gameHistory.playedAt,
  mode: gameHistory.mode,
  rounds: gameHistory.rounds,
  results: gameHistory.results,
  /** Modus, Seiten mit Mitgliedern und Runden (Frage, Gebot, Bieter, Ergebnis, Punkte). */
  payload: gameHistory.payload,
  host: users.username,
};

/** Eigene Spielhistorie: jede angemeldete Person sieht nur Spiele, die sie selbst moderiert hat. */
export function registerHistory(app: FastifyInstance, db: Db): void {
  app.get('/api/history', { preHandler: requireUser }, async (req) => {
    const q = parseBody(HistoryQuery, req.query);
    const items = await db
      .select(historyItem)
      .from(gameHistory)
      .leftJoin(users, eq(users.id, gameHistory.hostUserId))
      .where(eq(gameHistory.hostUserId, currentAuth(req).user.id))
      .orderBy(desc(gameHistory.playedAt))
      .limit(q.limit)
      .offset(q.offset);
    return { items };
  });
}
