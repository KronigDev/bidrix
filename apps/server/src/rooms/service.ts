import { randomUUID } from 'node:crypto';
import { createGame, projectHost, type GameState } from '@bidrix/game-engine';
import {
  GameConfigSchema,
  unknownQuestionIds,
  type GameConfig,
  type Question,
  type TeamColor,
} from '@bidrix/shared';
import { and, count, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { getSettings } from '../admin/settings.ts';
import { hashPassword, verifyPassword } from '../auth/password.ts';
import { hashToken, newToken } from '../auth/tokens.ts';
import type { Config } from '../config.ts';
import type { Db, Executor } from '../db/pool.ts';
import { gameSessions, questionSets, roomParticipants, roomTeams, rooms } from '../db/schema.ts';
import { rebuildLobby, type LobbyParticipant, type LobbyTeam } from '../game/lobby.ts';
import type { GameService } from '../game/service.ts';
import { AppError } from '../http/errors.ts';
import {
  buildGameSnapshot,
  canRead,
  latestVersionId,
  latestVersionWith,
  type Actor,
} from '../question-sets/service.ts';
import { generateRoomCode, linkToken, normalizeRoomCode } from './codes.ts';
import { FailureLimiter } from './limiter.ts';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const CONTROL = /[\p{Cc}\p{Cf}]/gu;

export const PinSchema = z.string().regex(/^\d{4,12}$/u, 'PIN: 4–12 Ziffern');
export const CreateRoomSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  questionSetId: z.string().regex(UUID),
  config: z.record(z.string(), z.unknown()).default({}),
  pin: PinSchema.optional(),
  spectatorsEnabled: z.boolean().default(false),
  /** Namen der beiden Standardteams im Teammodus, vom Client lokalisiert (Standard „Team 1“/„Team 2“). */
  teamNames: z.tuple([z.string().max(200), z.string().max(200)]).optional(),
});
export const UpdateRoomSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  questionSetId: z.string().regex(UUID).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  pin: PinSchema.nullable().optional(),
  spectatorsEnabled: z.boolean().optional(),
});
export const JoinSchema = z.strictObject({
  name: z.string().max(200),
  avatarSeed: z.string().trim().min(1).max(64),
  pin: z.string().max(20).optional(),
});

export type RoomRow = typeof rooms.$inferSelect;
type ParticipantRow = typeof roomParticipants.$inferSelect;

/** Standardteams eines neuen Raums im Teammodus. */
export const DEFAULT_TEAMS: readonly { name: string; color: TeamColor }[] = [
  { name: 'Team 1', color: 'coral' },
  { name: 'Team 2', color: 'azure' },
];

export function participantCookie(roomId: string): string {
  return `bx_p_${roomId}`;
}

/** Anzeigename: NFKC, Steuerzeichen entfernt, Leerraum zusammengefasst, 1–32 Zeichen. */
export function cleanDisplayName(raw: string): string {
  const n = raw.normalize('NFKC').replace(CONTROL, '').replace(/\s+/gu, ' ').trim();
  if (n.length < 1 || n.length > 32)
    throw new AppError('VALIDATION', 400, 'Der Name muss 1–32 Zeichen lang sein');
  return n;
}

/** Teamname wie in der Engine: NFKC, Leerraum zusammengefasst, 1–40 Zeichen. */
export function cleanTeamName(raw: string): string {
  const n = raw.normalize('NFKC').replace(CONTROL, '').replace(/\s+/gu, ' ').trim();
  if (n.length < 1 || n.length > 40)
    throw new AppError('VALIDATION', 400, 'Der Teamname muss 1–40 Zeichen lang sein');
  return n;
}

/** Teams und (nicht ausgeschiedene) Teilnehmer eines Raums – Quelle für den Lobby-Zustand. */
export async function lobbyOf(
  tx: Executor,
  roomId: string,
): Promise<{ teams: LobbyTeam[]; participants: LobbyParticipant[] }> {
  const teams = await tx
    .select({ id: roomTeams.id, name: roomTeams.name, color: roomTeams.color, position: roomTeams.position })
    .from(roomTeams)
    .where(eq(roomTeams.roomId, roomId))
    .orderBy(roomTeams.position);
  const people = await tx
    .select()
    .from(roomParticipants)
    .where(and(eq(roomParticipants.roomId, roomId), isNull(roomParticipants.kickedAt)))
    .orderBy(roomParticipants.joinedAt, roomParticipants.id);
  return {
    teams: teams.map((t) => ({ ...t, color: t.color as TeamColor })),
    participants: people.map((p) => ({
      id: p.id,
      name: p.displayName,
      avatarSeed: p.avatarSeed,
      hostManaged: p.kind === 'host_managed',
      teamId: p.teamId,
    })),
  };
}

export function isUnique(e: unknown, constraint?: string): boolean {
  const err = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const code = err.code ?? err.cause?.code;
  const c = err.constraint ?? err.cause?.constraint;
  return code === '23505' && (constraint === undefined || c === constraint);
}

function parseConfig(raw: Record<string, unknown>, maxPlayers: number): GameConfig {
  const r = GameConfigSchema.safeParse(raw);
  if (!r.success) {
    throw new AppError(
      'VALIDATION',
      400,
      'Ungültige Spieleinstellungen',
      r.error.issues.map((i) => ({ path: `config.${i.path.join('.')}`, message: i.message })),
    );
  }
  const config = r.data;
  if (config.maxPlayers > maxPlayers) config.maxPlayers = maxPlayers;
  return config;
}

/** Die Fragenauswahl (`config.questionIds`) muss vollständig aus der verwendeten Set-Version stammen. */
function checkSelection(config: GameConfig, questions: readonly Question[]): void {
  const unknown = unknownQuestionIds(
    config.questionIds,
    questions.map((q) => q.id),
  );
  if (unknown.length > 0) {
    throw new AppError('VALIDATION', 400, 'Ungültige Spieleinstellungen', [
      { path: 'config.questionIds', message: `Nicht im Fragenset: ${unknown.slice(0, 5).join(', ')}` },
    ]);
  }
}

export interface RoomServiceDeps {
  db: Db;
  config: Config;
  games: GameService;
  now: () => number;
  random: () => number;
  onRoomClosed?: (roomId: string) => void | Promise<void>;
}

export type LinkKind = 'spectate' | 'display';

export class RoomService {
  readonly #d: RoomServiceDeps;
  readonly pinLimiter: FailureLimiter;
  readonly #closedListeners: ((roomId: string) => void | Promise<void>)[] = [];
  readonly #linkListeners: ((roomId: string, kind: LinkKind) => void | Promise<void>)[] = [];

  constructor(deps: RoomServiceDeps) {
    this.#d = deps;
    this.pinLimiter = new FailureLimiter(10, 15 * 60_000, deps.now);
    // Ein Rauswurf ist dauerhaft: Teilnehmer-Cookie und Name werden ungültig, auch über Neustarts hinweg.
    deps.games.onCommit(async (c) => {
      for (const { command } of c.commands) {
        if (command.type !== 'player.remove') continue;
        const removed = command.playerId;
        if (c.state.players.some((p) => p.id === removed)) continue;
        await this.#d.db
          .update(roomParticipants)
          .set({ kickedAt: new Date(this.#d.now()) })
          .where(
            and(
              eq(roomParticipants.id, removed),
              eq(roomParticipants.roomId, c.roomId),
              isNull(roomParticipants.kickedAt),
            ),
          );
      }
    });
  }

  onClosed(fn: (roomId: string) => void | Promise<void>): void {
    this.#closedListeners.push(fn);
  }

  /** Wird aufgerufen, wenn ein Zuschauer- oder Display-Link ungültig wird (rotiert oder Zuschauer deaktiviert). */
  onLinkRevoked(fn: (roomId: string, kind: LinkKind) => void | Promise<void>): void {
    this.#linkListeners.push(fn);
  }

  async #linkRevoked(roomId: string, kind: LinkKind): Promise<void> {
    for (const fn of this.#linkListeners) await fn(roomId, kind);
  }

  async rotateLink(actor: Actor, id: string, kind: LinkKind): Promise<string> {
    const room = await this.hostRoom(actor, id);
    const token = linkToken();
    await this.#d.db
      .update(rooms)
      .set({
        ...(kind === 'spectate' ? { spectatorToken: token } : { displayToken: token }),
        updatedAt: new Date(this.#d.now()),
      })
      .where(eq(rooms.id, room.id));
    await this.#linkRevoked(room.id, kind);
    return token;
  }

  joinUrl(code: string): string {
    return `${this.#d.config.publicOrigin}/join/${code}`;
  }

  async #publishedVersion(tx: Executor, actor: Actor, setId: string): Promise<string> {
    const [set] = await tx.select().from(questionSets).where(eq(questionSets.id, setId)).limit(1);
    if (!set || !canRead(actor, set)) throw new AppError('NOT_FOUND', 404, 'Fragenset nicht gefunden');
    const v = await latestVersionId(tx, setId);
    if (!v) throw new AppError('SET_NOT_PUBLISHED', 409, 'Das Fragenset muss zuerst veröffentlicht werden');
    return v;
  }

  async gameDefaults(): Promise<GameConfig> {
    return (await getSettings(this.#d.db, this.#d.config)).gameDefaults;
  }

  async createRoom(actor: Actor, input: z.infer<typeof CreateRoomSchema>): Promise<RoomRow> {
    const { db } = this.#d;
    const settings = await getSettings(db, this.#d.config);
    const config = parseConfig(input.config, settings.maxPlayersPerRoom);
    const teamNames = (input.teamNames ?? DEFAULT_TEAMS.map((t) => t.name)).map(cleanTeamName);
    if (teamNames[0]?.toLowerCase() === teamNames[1]?.toLowerCase())
      throw new AppError('VALIDATION', 400, 'Die Teamnamen müssen verschieden sein');
    const pinHash = input.pin ? await hashPassword(input.pin) : null;
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bidrix_rooms'))`);
      const [active] = await tx.select({ n: count() }).from(rooms).where(ne(rooms.status, 'closed'));
      if ((active?.n ?? 0) >= settings.maxRooms) {
        throw new AppError('ROOM_LIMIT', 409, 'Die maximale Anzahl aktiver Räume ist erreicht');
      }
      const versionId = await this.#publishedVersion(tx, actor, input.questionSetId);
      // Vollständiger Snapshot; die Engine übernimmt daraus genau die gewählten Fragen.
      const questions = await buildGameSnapshot(tx, versionId, { shuffle: false, random: this.#d.random });
      checkSelection(config, questions);
      for (let attempt = 0; ; attempt++) {
        const code = generateRoomCode();
        const [taken] = await tx
          .select({ id: rooms.id })
          .from(rooms)
          .where(and(eq(rooms.code, code), ne(rooms.status, 'closed')));
        if (taken) {
          if (attempt > 20) throw new AppError('UNAVAILABLE', 503, 'Kein freier Raumcode gefunden');
          continue;
        }
        const now = new Date(this.#d.now());
        const [room] = await tx
          .insert(rooms)
          .values({
            code,
            name: input.name,
            hostUserId: actor.id,
            questionSetId: input.questionSetId,
            config,
            pinHash,
            spectatorsEnabled: input.spectatorsEnabled,
            status: 'open',
            spectatorToken: linkToken(),
            displayToken: linkToken(),
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        if (!room) throw new Error('insert failed');
        // Teammodus: zwei Teams leben ab jetzt am Raum (Positionen 0/1, Farben coral/azure).
        const teams: LobbyTeam[] =
          config.teamMode === 'teams'
            ? DEFAULT_TEAMS.map((t, position) => ({
                id: randomUUID(),
                name: teamNames[position] ?? t.name,
                color: t.color,
                position,
              }))
            : [];
        if (teams.length > 0) {
          await tx.insert(roomTeams).values(teams.map((t) => ({ ...t, roomId: room.id, createdAt: now })));
        }
        await this.#d.games.createGameForRoom(tx, {
          roomId: room.id,
          questionSetVersionId: versionId,
          config,
          questions,
          teams,
        });
        return room;
      }
    });
  }

  /** Raum für Host oder Admin; sonst „nicht gefunden“. */
  async hostRoom(actor: Actor, id: string): Promise<RoomRow> {
    if (!UUID.test(id)) throw new AppError('NOT_FOUND', 404, 'Raum nicht gefunden');
    const [room] = await this.#d.db
      .select()
      .from(rooms)
      .where(and(eq(rooms.id, id), ne(rooms.status, 'closed')))
      .limit(1);
    if (!room || (room.hostUserId !== actor.id && actor.role !== 'admin')) {
      throw new AppError('NOT_FOUND', 404, 'Raum nicht gefunden');
    }
    return room;
  }

  async listRooms(actor: Actor) {
    return this.#d.db
      .select({
        id: rooms.id,
        code: rooms.code,
        name: rooms.name,
        status: rooms.status,
        createdAt: rooms.createdAt,
        participants: sql<number>`(select count(*)::int from ${roomParticipants} p where p.room_id = ${rooms.id} and p.kicked_at is null)`,
      })
      .from(rooms)
      .where(and(eq(rooms.hostUserId, actor.id), ne(rooms.status, 'closed')))
      .orderBy(desc(rooms.createdAt));
  }

  async detail(actor: Actor, id: string) {
    const room = await this.hostRoom(actor, id);
    const game = await this.#d.games.active(room.id);
    return { room: this.describe(room), game: game ? projectHost(game.state) : null };
  }

  describe(room: RoomRow) {
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      status: room.status,
      locked: room.locked,
      hasPin: room.pinHash !== null,
      spectatorsEnabled: room.spectatorsEnabled,
      questionSetId: room.questionSetId,
      spectatorToken: room.spectatorToken,
      displayToken: room.displayToken,
      joinUrl: this.joinUrl(room.code),
      createdAt: room.createdAt,
    };
  }

  async updateRoom(actor: Actor, id: string, patch: z.infer<typeof UpdateRoomSchema>): Promise<void> {
    const room = await this.hostRoom(actor, id);
    const { db } = this.#d;
    const pinHash =
      patch.pin === undefined ? undefined : patch.pin === null ? null : await hashPassword(patch.pin);
    if (patch.config !== undefined || patch.questionSetId !== undefined) {
      const settings = await getSettings(db, this.#d.config);
      const config =
        patch.config === undefined ? null : parseConfig(patch.config, settings.maxPlayersPerRoom);
      await this.#d.games.replaceLobby(room.id, async (tx, game) => {
        if (game.state.phase !== 'lobby')
          throw new AppError('NOT_IN_LOBBY', 409, 'Nur in der Lobby änderbar');
        const versionId = patch.questionSetId
          ? await this.#publishedVersion(tx, actor, patch.questionSetId)
          : game.questionSetVersionId;
        // Immer der vollständige Snapshot der Version, damit eine geänderte Auswahl greifen kann.
        const questions = versionId
          ? await buildGameSnapshot(tx, versionId, { shuffle: false, random: this.#d.random })
          : game.state.questions;
        let next = config ?? game.state.config;
        // Eine Auswahl gehört zu ihrem Set: beim Set-Wechsel ohne neue Auswahl gilt wieder „alle Fragen“.
        const setChanged = patch.questionSetId !== undefined && patch.questionSetId !== room.questionSetId;
        if (setChanged && patch.config?.questionIds === undefined) next = { ...next, questionIds: null };
        checkSelection(next, questions);
        const fresh = createGame({ id: game.state.id, config: next, questions, now: this.#d.now() });
        // Teams und Teilnehmer aus der Datenbank: ein Wechsel des Spielmodus baut die Seiten neu auf. Ein Raum, der im
        // Einzelmodus angelegt wurde, hat noch keine Teams: dann entstehen die beiden Standardteams.
        let current = await lobbyOf(tx, room.id);
        if (next.teamMode === 'teams' && current.teams.length === 0) {
          const now = new Date(this.#d.now());
          await tx.insert(roomTeams).values(
            DEFAULT_TEAMS.map((t, position) => ({
              id: randomUUID(),
              roomId: room.id,
              name: t.name,
              color: t.color,
              position,
              createdAt: now,
            })),
          );
          current = await lobbyOf(tx, room.id);
        }
        const lobby = rebuildLobby(fresh, current, game.state.players);
        const state: GameState = { ...lobby, version: game.state.version + 1 };
        await tx
          .update(rooms)
          .set({
            ...(config || setChanged ? { config: next } : {}),
            ...(patch.questionSetId ? { questionSetId: patch.questionSetId } : {}),
          })
          .where(eq(rooms.id, room.id));
        return { state, ...(patch.questionSetId && versionId ? { questionSetVersionId: versionId } : {}) };
      });
    }
    await db
      .update(rooms)
      .set({
        ...(patch.name ? { name: patch.name } : {}),
        ...(pinHash === undefined ? {} : { pinHash }),
        ...(patch.spectatorsEnabled === undefined ? {} : { spectatorsEnabled: patch.spectatorsEnabled }),
        updatedAt: new Date(this.#d.now()),
      })
      .where(eq(rooms.id, room.id));
    if (patch.spectatorsEnabled === false) await this.#linkRevoked(room.id, 'spectate');
  }

  async rotateInvitation(actor: Actor, id: string): Promise<string> {
    const room = await this.hostRoom(actor, id);
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      try {
        await this.#d.db
          .update(rooms)
          .set({ code, updatedAt: new Date(this.#d.now()) })
          .where(eq(rooms.id, room.id));
        return code;
      } catch (e) {
        if (!isUnique(e)) throw e;
      }
    }
    throw new AppError('UNAVAILABLE', 503, 'Kein freier Raumcode gefunden');
  }

  async setLocked(actor: Actor, id: string, locked: boolean): Promise<void> {
    const room = await this.hostRoom(actor, id);
    await this.#d.db
      .update(rooms)
      .set({ locked, updatedAt: new Date(this.#d.now()) })
      .where(eq(rooms.id, room.id));
  }

  async closeRoom(actor: Actor, id: string): Promise<void> {
    const room = await this.hostRoom(actor, id);
    const now = new Date(this.#d.now());
    await this.#d.db
      .update(rooms)
      .set({ status: 'closed', closedAt: now, updatedAt: now })
      .where(eq(rooms.id, room.id));
    await this.afterClose(room.id);
  }

  /** Folgen einer Schließung (auch durch Admins): aktives Spiel beenden, Verbindungen trennen. */
  async afterClose(roomId: string): Promise<void> {
    await this.#d.games.queue.run(roomId, () =>
      this.#d.db
        .update(gameSessions)
        .set({ status: 'aborted', finishedAt: new Date(this.#d.now()) })
        .where(and(eq(gameSessions.roomId, roomId), eq(gameSessions.status, 'active'))),
    );
    await this.#d.onRoomClosed?.(roomId);
    for (const fn of this.#closedListeners) await fn(roomId);
  }

  async restartGame(actor: Actor, id: string, questionSetId?: string): Promise<void> {
    const room = await this.hostRoom(actor, id);
    const { db } = this.#d;
    await this.#d.games.queue.run(room.id, () =>
      db.transaction(async (tx) => {
        const current = await this.#d.games.active(room.id, tx);
        if (current && current.state.phase !== 'lobby') {
          await tx
            .update(gameSessions)
            .set({ status: 'aborted', finishedAt: new Date(this.#d.now()) })
            .where(eq(gameSessions.id, current.id));
        } else if (current) {
          await tx.delete(gameSessions).where(eq(gameSessions.id, current.id));
        }
        const setId = questionSetId ?? room.questionSetId;
        if (!setId) throw new AppError('NOT_FOUND', 404, 'Fragenset nicht gefunden');
        let config = GameConfigSchema.parse(room.config);
        // Neues Set: die alte Auswahl passt nicht mehr. Gleiches Set: die neueste Version, die sie noch enthält.
        if (setId !== room.questionSetId) config = { ...config, questionIds: null };
        let versionId = await this.#publishedVersion(tx, actor, setId);
        if (config.questionIds !== null) {
          const pinned = await latestVersionWith(tx, setId, config.questionIds);
          if (pinned) versionId = pinned.id;
          else config = { ...config, questionIds: null };
        }
        const questions = await buildGameSnapshot(tx, versionId, { shuffle: false, random: this.#d.random });
        await this.#d.games.createGameForRoom(tx, {
          roomId: room.id,
          questionSetVersionId: versionId,
          config,
          questions,
          ...(await lobbyOf(tx, room.id)),
        });
        await tx
          .update(rooms)
          .set({ status: 'open', questionSetId: setId, config, updatedAt: new Date(this.#d.now()) })
          .where(eq(rooms.id, room.id));
      }),
    );
    await this.#d.games.publishCurrent(room.id);
  }

  async qrSvg(actor: Actor, id: string): Promise<string> {
    const room = await this.hostRoom(actor, id);
    return QRCode.toString(this.joinUrl(room.code), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  }

  // ---- Öffentlicher Beitritt ----

  async #byCode(rawCode: string): Promise<RoomRow> {
    const code = normalizeRoomCode(rawCode);
    const [room] = code
      ? await this.#d.db
          .select()
          .from(rooms)
          .where(and(eq(rooms.code, code), ne(rooms.status, 'closed')))
          .limit(1)
      : [];
    if (!room) throw new AppError('ROOM_NOT_FOUND', 404, 'Raum nicht gefunden');
    return room;
  }

  async #capacity(room: RoomRow): Promise<{ full: boolean; accepting: boolean }> {
    const game = await this.#d.games.active(room.id);
    const players = game ? game.state.players.filter((p) => !p.removed).length : 0;
    const max = game?.state.config.maxPlayers ?? 0;
    const phase = game?.state.phase;
    const accepting = !!game && !room.locked && (phase === 'lobby' || game.state.config.allowLateJoin);
    return { full: players >= max, accepting };
  }

  async joinInfo(code: string) {
    const room = await this.#byCode(code);
    const cap = await this.#capacity(room);
    return {
      roomName: room.name,
      requiresPin: room.pinHash !== null,
      full: cap.full,
      acceptingPlayers: cap.accepting,
    };
  }

  async join(
    code: string,
    ip: string,
    input: z.infer<typeof JoinSchema>,
  ): Promise<{ room: RoomRow; participantId: string; token: string }> {
    const room = await this.#byCode(code);
    const limitKey = `${ip}|${room.id}`;
    if (this.pinLimiter.blocked(limitKey))
      throw new AppError('RATE_LIMITED', 429, 'Zu viele falsche PIN-Eingaben');
    if (room.pinHash && !(input.pin !== undefined && (await verifyPassword(room.pinHash, input.pin)))) {
      this.pinLimiter.fail(limitKey);
      throw new AppError('WRONG_PIN', 403, 'Die PIN ist falsch');
    }
    if (room.locked) throw new AppError('ROOM_LOCKED', 423, 'Der Raum ist gesperrt');
    const name = cleanDisplayName(input.name);
    const cap = await this.#capacity(room);
    if (cap.full) throw new AppError('ROOM_FULL', 409, 'Der Raum ist voll');
    if (!cap.accepting) throw new AppError('LATE_JOIN_DISABLED', 409, 'Das Spiel läuft bereits');
    const { token, hash } = newToken();
    let participant: ParticipantRow | undefined;
    try {
      [participant] = await this.#d.db
        .insert(roomParticipants)
        .values({
          id: randomUUID(),
          roomId: room.id,
          displayName: name,
          avatarSeed: input.avatarSeed,
          tokenHash: hash,
        })
        .returning();
    } catch (e) {
      if (isUnique(e, 'room_participants_name_key'))
        throw new AppError('NAME_TAKEN', 409, 'Dieser Name ist schon vergeben');
      throw e;
    }
    if (!participant) throw new Error('insert failed');
    const r = await this.#d.games.execute({
      roomId: room.id,
      actor: { role: 'system' },
      actorRef: participant.id,
      actionId: randomUUID(),
      command: {
        type: 'player.add',
        player: { id: participant.id, name, avatarSeed: input.avatarSeed, hostManaged: false },
      },
    });
    if (!r.ok) {
      await this.#d.db.delete(roomParticipants).where(eq(roomParticipants.id, participant.id));
      if (r.error === 'ROOM_FULL') throw new AppError('ROOM_FULL', 409, 'Der Raum ist voll');
      if (r.error === 'LATE_JOIN_DISABLED')
        throw new AppError('LATE_JOIN_DISABLED', 409, 'Das Spiel läuft bereits');
      if (r.error === 'INVALID_PAYLOAD')
        throw new AppError('VALIDATION', 400, r.message ?? 'Ungültiger Name');
      throw new AppError('UNAVAILABLE', 503, 'Beitritt gerade nicht möglich');
    }
    return { room, participantId: participant.id, token };
  }

  /** Teilnehmer anhand des raumgebundenen Cookies; fremde Räume oder Ausgeschiedene → null. */
  async participant(roomId: string, token: string | undefined): Promise<ParticipantRow | null> {
    if (!UUID.test(roomId) || !token || token.length > 100) return null;
    const [p] = await this.#d.db
      .select()
      .from(roomParticipants)
      .innerJoin(rooms, eq(rooms.id, roomParticipants.roomId))
      .where(
        and(
          eq(roomParticipants.tokenHash, hashToken(token)),
          // Gastspieler (`host_managed`) haben kein Token und verbinden sich nie selbst.
          eq(roomParticipants.kind, 'device'),
          eq(roomParticipants.roomId, roomId),
          isNull(roomParticipants.kickedAt),
          ne(rooms.status, 'closed'),
        ),
      )
      .limit(1);
    return p?.room_participants ?? null;
  }

  async roomName(roomId: string): Promise<string> {
    const [r] = await this.#d.db.select({ name: rooms.name }).from(rooms).where(eq(rooms.id, roomId));
    return r?.name ?? '';
  }

  /**
   * Freiwilliges Verlassen. Die Teilnahme endet (kicked_at) nur, wenn der Spieler aus dem Spiel entfernt wurde oder
   * es kein aktives Spiel bzw. keinen Spieler darin gibt (NOT_FOUND). Scheitert das Entfernen, bleibt alles beim
   * Alten und der Aufrufer erhält einen Fehler – sonst stünde ein Geist im Spielzustand.
   */
  async leave(p: ParticipantRow): Promise<void> {
    const r = await this.#d.games.execute({
      roomId: p.roomId,
      actor: { role: 'system' },
      actorRef: p.id,
      actionId: randomUUID(),
      command: { type: 'player.remove', playerId: p.id },
    });
    if (!r.ok && r.error !== 'NOT_FOUND') {
      throw new AppError('UNAVAILABLE', 503, 'Verlassen gerade nicht möglich – bitte erneut versuchen');
    }
    await this.#d.db
      .update(roomParticipants)
      .set({ kickedAt: new Date(this.#d.now()) })
      .where(eq(roomParticipants.id, p.id));
  }

  async byLinkToken(
    kind: 'spectate' | 'display',
    token: string,
  ): Promise<{ roomId: string; roomName: string }> {
    const room = await this.#linkRoom(kind, token);
    return { roomId: room.id, roomName: room.name };
  }

  /** Präsentationslink: zeigt in der Lobby, wie man beitritt (Code, Adresse, QR). Zuschauerlinks bekommen das nicht. */
  async displayInfo(
    token: string,
  ): Promise<{ roomId: string; roomName: string; code: string; joinUrl: string }> {
    const room = await this.#linkRoom('display', token);
    return { roomId: room.id, roomName: room.name, code: room.code, joinUrl: this.joinUrl(room.code) };
  }

  async displayQrSvg(token: string): Promise<string> {
    const room = await this.#linkRoom('display', token);
    return QRCode.toString(this.joinUrl(room.code), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  }

  async #linkRoom(kind: 'spectate' | 'display', token: string): Promise<RoomRow> {
    const valid = /^[\w-]{20,64}$/u.test(token);
    const col = kind === 'spectate' ? rooms.spectatorToken : rooms.displayToken;
    const [room] = valid
      ? await this.#d.db
          .select()
          .from(rooms)
          .where(and(eq(col, token), ne(rooms.status, 'closed')))
          .limit(1)
      : [];
    if (!room || (kind === 'spectate' && !room.spectatorsEnabled))
      throw new AppError('NOT_FOUND', 404, 'Link ungültig');
    return room;
  }
}
