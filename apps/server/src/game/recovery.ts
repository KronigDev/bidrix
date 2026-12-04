import { randomUUID } from 'node:crypto';
import type { GameState } from '@bidrix/game-engine';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/pool.ts';
import { gameSessions, instanceSettings } from '../db/schema.ts';
import type { GameService } from './service.ts';

export interface Heartbeat {
  beat(): Promise<void>;
  stop(): void;
}

/** Schreibt regelmäßig einen Lebenszeichen-Zeitstempel; nach einem Absturz friert die Wiederherstellung dort ein. */
export function startHeartbeat(db: Db, now: () => number, intervalMs = 10_000): Heartbeat {
  const beat = async () => {
    await db
      .update(instanceSettings)
      .set({ lastHeartbeatAt: new Date(now()) })
      .where(eq(instanceSettings.id, 1));
  };
  const timer = setInterval(() => {
    void beat().catch(() => undefined);
  }, intervalMs);
  timer.unref();
  return {
    beat,
    stop: () => {
      clearInterval(timer);
    },
  };
}

/** Überlegungszeit wird immer pausiert (Listen werden gerade geschrieben), auch ohne Zeitbegrenzung. */
const NEEDS_PAUSE = new Set(['thinking']);
const NEVER = new Set(['lobby', 'paused', 'finished', 'aborted']);

/**
 * Pausiert werden Spiele mit laufendem Timer – Überlegungszeit, Bietzeit (`bidding`) und Beweistimer (`proving`) –
 * sowie jede Überlegungsphase. Ohne laufenden Timer verliert in `bidding`/`proving` niemand Zeit.
 */
function needsPause(s: GameState): boolean {
  if (NEVER.has(s.phase)) return false;
  return s.timer?.running === true || NEEDS_PAUSE.has(s.phase);
}

export interface RecoveryDeps {
  db: Db;
  games: GameService;
  now: () => number;
  log: { error(obj: unknown, msg: string): void; info?(obj: unknown, msg: string): void };
}

/**
 * Nach einem Neustart werden laufende Spiele pausiert. Die Restzeit friert auf dem Stand des letzten Heartbeats ein,
 * damit niemand durch die Ausfallzeit Zeit verliert. Moderatoren setzen das Spiel bewusst fort.
 */
export async function recoverGames(deps: RecoveryDeps): Promise<{ paused: string[] }> {
  const [settings] = await deps.db
    .select({ at: instanceSettings.lastHeartbeatAt })
    .from(instanceSettings)
    .where(eq(instanceSettings.id, 1));
  const heartbeat = settings?.at?.getTime() ?? deps.now();
  const active = await deps.db
    .select({ roomId: gameSessions.roomId, state: gameSessions.state })
    .from(gameSessions)
    .where(eq(gameSessions.status, 'active'));
  const paused: string[] = [];
  for (const g of active) {
    const state = g.state as GameState;
    if (!needsPause(state)) continue;
    const t = state.timer;
    const timerStart =
      t?.running && t.deadlineAt !== null && t.durationMs !== null ? t.deadlineAt - t.durationMs : -Infinity;
    const at = Math.min(Math.max(heartbeat, timerStart), deps.now());
    const r = await deps.games.execute({
      roomId: g.roomId,
      actor: { role: 'system' },
      actorRef: 'recovery',
      actionId: randomUUID(),
      command: { type: 'game.pause' },
      now: at,
    });
    if (r.ok) paused.push(g.roomId);
    else deps.log.error({ roomId: g.roomId, error: r.error }, 'recovery pause failed');
  }
  return { paused };
}
