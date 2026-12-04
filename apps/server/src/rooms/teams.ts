import { randomUUID } from 'node:crypto';
import type { Command, GameState } from '@bidrix/game-engine';
import { TEAM_COLORS } from '@bidrix/shared';
import { and, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Tx } from '../db/pool.ts';
import { roomParticipants, roomTeams } from '../db/schema.ts';
import type { ExecuteError, GameService, PersistHook } from '../game/service.ts';
import { AppError } from '../http/errors.ts';
import type { Actor } from '../question-sets/service.ts';
import { cleanDisplayName, isUnique, type RoomService } from './service.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const color = z.enum(TEAM_COLORS);
/** Name wird von der Engine normalisiert und geprüft (1–40 Zeichen). */
const teamName = z.string().max(200);
const expectedVersion = z.int().min(0).optional();

export const CreateTeamSchema = z.strictObject({ name: teamName, color, expectedVersion });
export const UpdateTeamSchema = z
  .strictObject({ name: teamName.optional(), color: color.optional(), expectedVersion })
  .refine((b) => b.name !== undefined || b.color !== undefined, { error: 'Name oder Farbe fehlt' });
export const DeleteTeamSchema = z.strictObject({ expectedVersion }).default({});
export const CreateGuestSchema = z.strictObject({
  name: z.string().max(200),
  avatarSeed: z.string().trim().min(1).max(64).optional(),
  expectedVersion,
});
export const AssignTeamSchema = z.strictObject({ teamId: z.uuid().nullable(), expectedVersion });

const STATUS: Partial<Record<ExecuteError, { status: number; message: string }>> = {
  NOT_FOUND: { status: 404, message: 'Nicht gefunden' },
  FORBIDDEN: { status: 403, message: 'Nicht erlaubt' },
  INVALID_PAYLOAD: { status: 400, message: 'Ungültige Eingabe' },
  STALE_VERSION: { status: 409, message: 'Der Spielstand hat sich geändert – bitte neu laden' },
  INVALID_TRANSITION: { status: 409, message: 'In diesem Spielmodus oder dieser Phase nicht möglich' },
  SIDES_FROZEN: { status: 409, message: 'Teams sind ab Spielstart festgelegt' },
  TEAM_LIMIT: { status: 409, message: 'Teamgrenze erreicht' },
  ROOM_FULL: { status: 409, message: 'Der Raum ist voll' },
  LATE_JOIN_DISABLED: { status: 409, message: 'Ein späterer Beitritt ist nicht möglich' },
  NAME_TAKEN: { status: 409, message: 'Dieser Name ist schon vergeben' },
};

/** Engine- bzw. Ausführungsfehler als HTTP-Fehler (stabile Codes, keine internen Details). */
function toAppError(error: ExecuteError, message?: string): AppError {
  const known = STATUS[error];
  if (!known) return new AppError('UNAVAILABLE', 503, 'Gerade nicht möglich – bitte erneut versuchen');
  const code = error === 'INVALID_PAYLOAD' ? 'VALIDATION' : error;
  return new AppError(
    code,
    known.status,
    error === 'INVALID_PAYLOAD' ? (message ?? known.message) : known.message,
  );
}

/**
 * Eindeutigkeitsverletzungen der Datenbank (Team- oder Spielername schon vergeben, z. B. durch eine Zeile, die der
 * Spielzustand nicht kennt) sind ein Namenskonflikt, kein Serverfehler. Die Transaktion wird trotzdem zurückgerollt.
 */
function nameConflictsAsTaken(persist: PersistHook): PersistHook {
  return async (tx, after) => {
    try {
      return await persist(tx, after);
    } catch (e) {
      if (isUnique(e)) return 'NAME_TAKEN';
      throw e;
    }
  };
}

/**
 * Verwaltung von Teams und Gastspielern durch die Regie. Jede Änderung schreibt die Datenbankzeile und führt das
 * passende Engine-Kommando in derselben Transaktion und Raum-Warteschlange aus (`GameService.executeManaged`):
 * lehnt die Engine ab, bleibt auch die Datenbank unverändert.
 */
export class TeamService {
  readonly #db: Db;
  readonly #games: GameService;
  readonly #rooms: RoomService;
  readonly #now: () => number;

  constructor(deps: { db: Db; games: GameService; rooms: RoomService; now: () => number }) {
    this.#db = deps.db;
    this.#games = deps.games;
    this.#rooms = deps.rooms;
    this.#now = deps.now;
  }

  async #run(
    actor: Actor,
    roomId: string,
    command: Command,
    persist?: PersistHook,
  ): Promise<{ version: number }> {
    const room = await this.#rooms.hostRoom(actor, roomId);
    const r = await this.#games.executeManaged({
      roomId: room.id,
      actor: { role: 'host' },
      actorRef: actor.id,
      actionId: randomUUID(),
      command,
      ...(persist ? { persist: nameConflictsAsTaken(persist) } : {}),
    });
    if (!r.ok) throw toAppError(r.error, r.message);
    return { version: r.version };
  }

  async createTeam(actor: Actor, roomId: string, input: z.infer<typeof CreateTeamSchema>) {
    const id = randomUUID();
    const command: Command = {
      type: 'team.create',
      team: { id, name: input.name, color: input.color },
      ...versioned(input.expectedVersion),
    };
    const r = await this.#run(actor, roomId, command, async (tx, after) => {
      const team = after.sides.find((x) => x.id === id);
      if (!team) return 'NOT_FOUND';
      await tx.insert(roomTeams).values({
        id,
        roomId,
        name: team.name,
        color: team.color,
        position: team.position,
        createdAt: new Date(this.#now()),
      });
      return undefined;
    });
    return { ...r, team: { id } };
  }

  async updateTeam(
    actor: Actor,
    roomId: string,
    teamId: string,
    input: z.infer<typeof UpdateTeamSchema>,
  ): Promise<{ version: number }> {
    if (!UUID.test(teamId)) throw new AppError('NOT_FOUND', 404, 'Team nicht gefunden');
    const command: Command = {
      type: 'team.update',
      teamId,
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.color === undefined ? {} : { color: input.color }),
      ...versioned(input.expectedVersion),
    };
    return this.#run(actor, roomId, command, async (tx, after) => {
      const team = after.sides.find((x) => x.id === teamId);
      if (!team) return 'NOT_FOUND';
      const updated = await tx
        .update(roomTeams)
        .set({ name: team.name, color: team.color })
        .where(and(eq(roomTeams.id, teamId), eq(roomTeams.roomId, roomId)))
        .returning({ id: roomTeams.id });
      return updated.length === 1 ? undefined : 'NOT_FOUND';
    });
  }

  async deleteTeam(
    actor: Actor,
    roomId: string,
    teamId: string,
    input: z.infer<typeof DeleteTeamSchema>,
  ): Promise<{ version: number }> {
    if (!UUID.test(teamId)) throw new AppError('NOT_FOUND', 404, 'Team nicht gefunden');
    const command: Command = { type: 'team.remove', teamId, ...versioned(input.expectedVersion) };
    return this.#run(actor, roomId, command, async (tx, after) => {
      const [gone] = await tx
        .delete(roomTeams)
        .where(and(eq(roomTeams.id, teamId), eq(roomTeams.roomId, roomId)))
        .returning({ position: roomTeams.position });
      if (!gone) return 'NOT_FOUND';
      // Lückenlose Positionen wie in der Engine. Zeile für Zeile aufsteigend: Der Unique-Index (room_id, position)
      // wird je Zeile geprüft, ein einzelnes UPDATE könnte je nach Reihenfolge kollidieren.
      const later = await tx
        .select({ id: roomTeams.id, position: roomTeams.position })
        .from(roomTeams)
        .where(and(eq(roomTeams.roomId, roomId), gt(roomTeams.position, gone.position)))
        .orderBy(roomTeams.position);
      for (const t of later) {
        await tx
          .update(roomTeams)
          .set({ position: t.position - 1 })
          .where(eq(roomTeams.id, t.id));
      }
      return positionsMatch(tx, roomId, after);
    });
  }

  /** Gastspieler ohne Gerät (`host_managed`, kein Token): handelt nur über die Regie. */
  async addGuest(actor: Actor, roomId: string, input: z.infer<typeof CreateGuestSchema>) {
    const name = cleanDisplayName(input.name);
    const id = randomUUID();
    const avatarSeed = input.avatarSeed ?? name;
    const command: Command = {
      type: 'player.add',
      player: { id, name, avatarSeed, hostManaged: true },
      ...versioned(input.expectedVersion),
    };
    const r = await this.#run(actor, roomId, command, async (tx) => {
      const [taken] = await tx
        .select({ id: roomParticipants.id })
        .from(roomParticipants)
        .where(
          and(
            eq(roomParticipants.roomId, roomId),
            sql`lower(${roomParticipants.displayName}) = lower(${name})`,
            sql`${roomParticipants.kickedAt} is null`,
          ),
        );
      if (taken) return 'NAME_TAKEN';
      await tx.insert(roomParticipants).values({
        id,
        roomId,
        kind: 'host_managed',
        displayName: name,
        avatarSeed,
        tokenHash: null,
      });
      return undefined;
    });
    return { ...r, participant: { id, name } };
  }

  /** Teamzuordnung eines Spielers (auch im laufenden Spiel); `team_id` spiegelt `GameService` aus dem Zustand. */
  async assignTeam(
    actor: Actor,
    roomId: string,
    participantId: string,
    input: z.infer<typeof AssignTeamSchema>,
  ): Promise<{ version: number }> {
    if (!UUID.test(participantId)) throw new AppError('NOT_FOUND', 404, 'Spieler nicht gefunden');
    return this.#run(actor, roomId, {
      type: 'team.assign',
      playerId: participantId,
      teamId: input.teamId,
      ...versioned(input.expectedVersion),
    });
  }

  /** Teams des Raums in Positionsreihenfolge. */
  async list(roomId: string) {
    return this.#db
      .select({
        id: roomTeams.id,
        name: roomTeams.name,
        color: roomTeams.color,
        position: roomTeams.position,
      })
      .from(roomTeams)
      .where(eq(roomTeams.roomId, roomId))
      .orderBy(roomTeams.position);
  }
}

function versioned(v: number | undefined): { expectedVersion?: number } {
  return v === undefined ? {} : { expectedVersion: v };
}

/** Sicherheitsnetz: Positionen in der Datenbank entsprechen denen der Engine. */
async function positionsMatch(tx: Tx, roomId: string, after: GameState): Promise<ExecuteError | undefined> {
  const rows = await tx
    .select({ id: roomTeams.id, position: roomTeams.position })
    .from(roomTeams)
    .where(eq(roomTeams.roomId, roomId));
  const ok =
    rows.length === after.sides.length &&
    rows.every((r) => after.sides.find((x) => x.id === r.id)?.position === r.position);
  return ok ? undefined : 'UNAVAILABLE';
}
