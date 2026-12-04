import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  CommandSchema,
  projectHostState,
  projectPlayersFrom,
  projectPublic,
  type Actor,
  type Command,
  type DomainEvent,
  type GameState,
} from '@bidrix/game-engine';
import {
  CLIENT_EVENTS,
  GameCommandPayloadSchema,
  HandshakeAuthSchema,
  NotesUpdatePayloadSchema,
  PLAYER_COMMANDS,
  SERVER_EVENTS,
  SOCKET_LIMITS,
  SOCKET_PATH,
  type CatalogPayload,
  type CommandAck,
  type PresencePayload,
  type Question,
  type StatePayload,
} from '@bidrix/shared';
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import { SESSION_COOKIE } from '../auth/guards.ts';
import { sessionPolicy } from '../auth/routes.ts';
import { resolveSession } from '../auth/sessions.ts';
import { hashToken } from '../auth/tokens.ts';
import type { Config } from '../config.ts';
import { AppError } from '../http/errors.ts';
import type { Db } from '../db/pool.ts';
import { rooms as roomsTable, sessions, users } from '../db/schema.ts';
import { BoundedMap } from '../game/bounded-map.ts';
import type { NoteItem, NotesService } from '../game/notes.ts';
import type { Committed, GameService } from '../game/service.ts';
import { participantCookie, type RoomService } from '../rooms/service.ts';
import { hasPollutionKeys } from './guard.ts';
import { SlidingWindow } from './rate.ts';

type Conn =
  | { kind: 'host'; roomId: string; userId: string; sessionToken: string }
  | { kind: 'player'; roomId: string; participantId: string }
  | { kind: 'spectator' | 'display'; roomId: string };

interface SocketData {
  conn: Conn;
  commands: SlidingWindow;
  notes: SlidingWindow;
}

interface ServerToClient {
  'game:state': (m: StatePayload<unknown, DomainEvent>) => void;
  'game:catalog': (m: CatalogPayload) => void;
  'notes:state': (m: { items: NoteItem[] }) => void;
  'room:presence': (p: PresencePayload) => void;
  'room:closed': () => void;
  'session:replaced': () => void;
  'room:kicked': () => void;
}

interface ClientToServer {
  'game:command': (payload: unknown, cb: unknown) => void;
  'notes:update': (payload: unknown, cb: unknown) => void;
  'time:sync': (cb: unknown) => void;
}

type LxServer = Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>;
type LxSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

export interface RealtimeDeps {
  app: FastifyInstance;
  db: Db;
  config: Config;
  games: GameService;
  rooms: RoomService;
  notes: NotesService;
  now: () => number;
  disconnectGraceMs?: number;
  hostRevalidateMs?: number;
  log: { error(obj: unknown, msg: string): void };
}

const PLAYER_ALLOWED = new Set<string>(PLAYER_COMMANDS);
/** Wie `resolveSession`: `lastSeenAt` wird höchstens einmal pro Minute aufgefrischt. */
const SESSION_TOUCH_MS = 60_000;
const ROOM = {
  host: (id: string) => `host:${id}`,
  players: (id: string) => `players:${id}`,
  participant: (id: string) => `participant:${id}`,
  public: (id: string) => `public:${id}`,
};

/** DB- oder andere Fehler außerhalb von execute: der Client bekommt eine klare Absage. */
function unavailable(): { ok: false; error: 'UNAVAILABLE' } {
  return { ok: false, error: 'UNAVAILABLE' };
}

/** Inhaltsschlüssel eines Fragenkatalogs; je Array-Instanz nur einmal berechnet (Kataloge sind unveränderlich). */
const catalogHashes = new WeakMap<Question[], string>();
function catalogKey(gameId: string, questions: Question[]): string {
  let hash = catalogHashes.get(questions);
  if (hash === undefined) {
    hash = createHash('sha256').update(JSON.stringify(questions)).digest('base64url').slice(0, 22);
    catalogHashes.set(questions, hash);
  }
  return `${gameId}:${hash}`;
}

function catalogOf(state: GameState): CatalogPayload {
  return { gameId: state.id, key: catalogKey(state.id, state.questions), questions: state.questions };
}

function ack(cb: unknown): (payload: unknown) => void {
  return typeof cb === 'function' ? (cb as (p: unknown) => void) : () => undefined;
}

/**
 * Socket.IO-Schicht. Jede Verbindung gehört genau einem Raum und einer Rolle; Broadcasts gehen nur an
 * die rollenspezifischen Socket-Räume und enthalten nur die passende Projektion.
 */
export class RealtimeHub {
  readonly io: LxServer;
  readonly #d: RealtimeDeps;
  readonly #grace = new Map<string, NodeJS.Timeout>();
  /** Zuletzt per Broadcast an die Regie eines Raums gesendeter Katalogschlüssel. */
  readonly #catalogSent = new BoundedMap<string, string>(5_000);
  readonly #revalidate: NodeJS.Timeout;

  constructor(deps: RealtimeDeps) {
    this.#d = deps;
    this.io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(deps.app.server, {
      path: SOCKET_PATH,
      serveClient: false,
      maxHttpBufferSize: SOCKET_LIMITS.maxPayloadBytes,
      allowRequest: (req: IncomingMessage, cb) => {
        cb(null, req.headers.origin === deps.config.publicOrigin);
      },
    });
    this.io.use((socket, next) => {
      this.#authenticate(socket).then(
        () => {
          next();
        },
        () => {
          next(new Error('UNAUTHORIZED'));
        },
      );
    });
    this.io.on('connection', (socket) => {
      this.#guard(this.#onConnection(socket), 'socket connection setup failed');
    });
    deps.games.onCommit((c) => this.#broadcast(c));
    deps.rooms.onClosed((roomId) => this.#closeRoom(roomId));
    deps.rooms.onLinkRevoked((roomId, kind) => this.#dropLink(roomId, kind));
    // Sitzungen können auch außerhalb dieses Prozesses widerrufen werden (CLI); regelmäßig nachprüfen.
    this.#revalidate = setInterval(() => {
      this.#guard(this.revalidateHosts(), 'host revalidation failed');
    }, deps.hostRevalidateMs ?? 30_000);
    this.#revalidate.unref();
  }

  /** Fehler außerhalb von execute dürfen den Prozess nie beenden. */
  #guard(p: Promise<unknown>, msg: string): void {
    p.catch((err: unknown) => {
      this.#d.log.error({ err }, msg);
    });
  }

  /**
   * Trennt Regie-Sockets, deren Sitzung widerrufen, abgelaufen oder deren Konto gesperrt ist. Lässt sich die Prüfung
   * wegen eines Datenbankfehlers nicht durchführen, bleibt der Socket verbunden (nächste Prüfung spätestens beim
   * nächsten Kommando bzw. nach 30 s); die übrigen Sockets werden trotzdem geprüft.
   */
  async revalidateHosts(): Promise<void> {
    const hosts = (await this.io.fetchSockets()).filter((s) => s.data.conn.kind === 'host');
    for (const socket of hosts) {
      const { conn } = socket.data;
      if (conn.kind !== 'host') continue;
      try {
        if (!(await this.#hostStillValid(conn))) socket.disconnect(true);
      } catch (err) {
        this.#d.log.error({ err, roomId: conn.roomId }, 'host revalidation skipped');
      }
    }
  }

  /**
   * Prüfung vor jedem Regie-Kommando mit einer einzigen Abfrage (Sitzung, Konto und Raumrecht). Muss die Sitzung
   * dabei geändert werden (abgelaufen → löschen, `lastSeenAt` auffrischen), übernimmt der vollständige Weg.
   */
  async #hostCommandAllowed(conn: Extract<Conn, { kind: 'host' }>): Promise<boolean> {
    if (!conn.sessionToken || conn.sessionToken.length > 100) return false;
    const [row] = await this.#d.db
      .select({
        userId: users.id,
        role: users.role,
        disabled: users.disabled,
        mustChangePassword: users.mustChangePassword,
        lastSeenAt: sessions.lastSeenAt,
        expiresAt: sessions.expiresAt,
        hostUserId: roomsTable.hostUserId,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(roomsTable, and(eq(roomsTable.id, conn.roomId), ne(roomsTable.status, 'closed')))
      .where(eq(sessions.tokenHash, hashToken(conn.sessionToken)))
      .limit(1);
    if (!row || row.mustChangePassword) return false;
    const policy = sessionPolicy(this.#d.config, this.#d.now);
    const now = policy.now();
    const needsWrite =
      row.disabled ||
      row.expiresAt.getTime() < now ||
      row.lastSeenAt.getTime() + policy.idleHours * 3_600_000 < now ||
      now - row.lastSeenAt.getTime() > SESSION_TOUCH_MS;
    if (needsWrite) return this.#hostStillValid(conn);
    if (row.userId !== conn.userId || row.hostUserId === null) return false;
    return row.hostUserId === row.userId || row.role === 'admin';
  }

  /**
   * true/false nur bei einer belastbaren Antwort. Datenbank- und andere unerwartete Fehler werden weitergeworfen –
   * ein vorübergehender Ausfall darf die Regie nicht trennen. Nur „Raum nicht (mehr) zugänglich“ zählt als ungültig.
   */
  async #hostStillValid(conn: Extract<Conn, { kind: 'host' }>): Promise<boolean> {
    const session = await resolveSession(
      this.#d.db,
      sessionPolicy(this.#d.config, this.#d.now),
      conn.sessionToken,
    );
    if (session?.user.id !== conn.userId || session.user.mustChangePassword) return false;
    try {
      await this.#d.rooms.hostRoom({ id: session.user.id, role: session.user.role }, conn.roomId);
      return true;
    } catch (err) {
      if (err instanceof AppError && err.status === 404) return false;
      throw err;
    }
  }

  get connectedSockets(): number {
    return this.io.engine.clientsCount;
  }

  async close(): Promise<void> {
    clearInterval(this.#revalidate);
    for (const t of this.#grace.values()) clearTimeout(t);
    this.#grace.clear();
    await this.io.close();
  }

  // ---- Verbindungsaufbau ----

  async #authenticate(socket: LxSocket): Promise<void> {
    const auth = HandshakeAuthSchema.parse(socket.handshake.auth);
    const cookies = this.#d.app.parseCookie(socket.handshake.headers.cookie ?? '');
    const { rooms } = this.#d;
    let conn: Conn;
    if (auth.kind === 'host') {
      if (!auth.roomId) throw new Error('roomId');
      const sessionToken = cookies[SESSION_COOKIE] ?? '';
      const session = await resolveSession(
        this.#d.db,
        sessionPolicy(this.#d.config, this.#d.now),
        sessionToken,
      );
      if (!session || session.user.mustChangePassword) throw new Error('session');
      await rooms.hostRoom({ id: session.user.id, role: session.user.role }, auth.roomId);
      conn = { kind: 'host', roomId: auth.roomId, userId: session.user.id, sessionToken };
    } else if (auth.kind === 'player') {
      if (!auth.roomId) throw new Error('roomId');
      const p = await rooms.participant(auth.roomId, cookies[participantCookie(auth.roomId)]);
      if (!p) throw new Error('participant');
      conn = { kind: 'player', roomId: auth.roomId, participantId: p.id };
    } else {
      const link = await rooms.byLinkToken(
        auth.kind === 'spectator' ? 'spectate' : 'display',
        auth.token ?? '',
      );
      conn = { kind: auth.kind, roomId: link.roomId };
    }
    socket.data = {
      conn,
      commands: new SlidingWindow(SOCKET_LIMITS.commandsPer5s, 5000),
      notes: new SlidingWindow(SOCKET_LIMITS.notesPerSecond, 1000),
    };
  }

  async #onConnection(socket: LxSocket): Promise<void> {
    const { conn } = socket.data;
    if (conn.kind === 'player') {
      // Ersetzung synchron, vor dem ersten await: Verbinden mehrere Tabs im selben Moment, sieht jede neue Verbindung
      // alle älteren (Socket.IO trägt Sockets vor dem connection-Ereignis ein) – am Ende bleibt genau die neueste.
      for (const old of this.io.sockets.sockets.values()) {
        const c = old.id === socket.id ? null : old.data.conn;
        if (c?.kind !== 'player' || c.participantId !== conn.participantId) continue;
        old.emit(SERVER_EVENTS.replaced);
        old.disconnect(true);
      }
      const grace = this.#grace.get(conn.participantId);
      if (grace) clearTimeout(grace);
      this.#grace.delete(conn.participantId);
      await socket.join([ROOM.participant(conn.participantId), ROOM.players(conn.roomId)]);
    } else if (conn.kind === 'host') {
      await socket.join(ROOM.host(conn.roomId));
    } else {
      await socket.join(ROOM.public(conn.roomId));
    }

    socket.on(CLIENT_EVENTS.command, (payload: unknown, cb: unknown) => {
      this.#guard(this.#onCommand(socket, payload).catch(unavailable).then(ack(cb)), 'command ack failed');
    });
    socket.on(CLIENT_EVENTS.notes, (payload: unknown, cb: unknown) => {
      this.#guard(this.#onNotes(socket, payload).catch(unavailable).then(ack(cb)), 'notes ack failed');
    });
    socket.on(CLIENT_EVENTS.timeSync, (cb: unknown) => {
      ack(cb)({ serverNow: this.#d.now() });
    });
    socket.on('disconnect', () => {
      this.#guard(this.#onDisconnect(conn), 'socket disconnect handling failed');
    });

    // Erstzustand in der Raum-Warteschlange lesen und senden: Commits (und ihre Broadcasts) laufen in derselben
    // Warteschlange, daher kann kein neuerer Stand vor diesem älteren beim Client ankommen.
    await this.#d.games.queue.run(conn.roomId, async () => {
      const game = await this.#d.games.active(conn.roomId);
      if (!game || !socket.connected) return;
      const serverNow = this.#d.now();
      if (conn.kind === 'host') {
        // Katalog vor dem ersten Zustand; danach nur bei Änderung (Broadcast).
        const catalog = catalogOf(game.state);
        socket.emit(SERVER_EVENTS.catalog, catalog);
        socket.emit(SERVER_EVENTS.state, {
          view: projectHostState(game.state, catalog.key),
          serverNow,
          events: [],
        });
      } else if (conn.kind === 'player') {
        const view = projectPlayersFrom(projectPublic(game.state), game.state);
        socket.emit(SERVER_EVENTS.state, { view, serverNow, events: [], playerId: conn.participantId });
      } else {
        socket.emit(SERVER_EVENTS.state, { view: projectPublic(game.state), serverNow, events: [] });
      }
    });
    if (conn.kind === 'player') {
      socket.emit(SERVER_EVENTS.notes, { items: await this.#d.notes.get(conn.roomId, conn.participantId) });
    }
    await this.#presence(conn.roomId);
  }

  // ---- Eingänge ----

  async #onCommand(socket: LxSocket, payload: unknown): Promise<CommandAck> {
    const { conn } = socket.data;
    if (!socket.data.commands.hit(this.#d.now())) return { ok: false, error: 'RATE_LIMITED' };
    if (hasPollutionKeys(payload)) return { ok: false, error: 'INVALID_PAYLOAD' };
    const parsed = GameCommandPayloadSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: 'INVALID_PAYLOAD' };
    let actor: Actor;
    let actorRef: string;
    if (conn.kind === 'host') {
      if (!(await this.#hostCommandAllowed(conn))) {
        socket.disconnect(true);
        return { ok: false, error: 'FORBIDDEN' };
      }
      actor = { role: 'host' };
      actorRef = conn.userId;
    } else if (conn.kind === 'player') {
      if (!PLAYER_ALLOWED.has(parsed.data.command.type)) return { ok: false, error: 'FORBIDDEN' };
      actor = { role: 'player', playerId: conn.participantId };
      actorRef = conn.participantId;
    } else {
      return { ok: false, error: 'FORBIDDEN' };
    }
    const command = CommandSchema.safeParse(parsed.data.command);
    if (!command.success)
      return { ok: false, error: 'INVALID_PAYLOAD', message: command.error.issues[0]?.message ?? '' };
    if (command.data.type === 'game.start' && conn.kind === 'host') {
      // Start immer über startGame: spielt die neueste veröffentlichte Version des Sets.
      return this.#d.games.startGame(conn.roomId, actorRef, {
        actionId: parsed.data.actionId,
        ...(command.data.expectedVersion === undefined
          ? {}
          : { expectedVersion: command.data.expectedVersion }),
      });
    }
    return this.#d.games.execute({
      roomId: conn.roomId,
      actor,
      actorRef,
      actionId: parsed.data.actionId,
      command: command.data,
    });
  }

  async #onNotes(socket: LxSocket, payload: unknown) {
    const { conn } = socket.data;
    if (conn.kind !== 'player') return { ok: false, error: 'FORBIDDEN' };
    if (!socket.data.notes.hit(this.#d.now())) return { ok: false, error: 'RATE_LIMITED' };
    if (hasPollutionKeys(payload)) return { ok: false, error: 'INVALID_PAYLOAD' };
    const parsed = NotesUpdatePayloadSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: 'INVALID_PAYLOAD' };
    const r = await this.#d.notes.update(conn.roomId, conn.participantId, parsed.data.items);
    if (!r.ok) return r;
    this.io
      .to(ROOM.participant(conn.participantId))
      .except(socket.id)
      .emit(SERVER_EVENTS.notes, { items: r.items });
    return { ok: true };
  }

  // ---- Ausgänge ----

  async #broadcast(c: Committed): Promise<void> {
    const serverNow = this.#d.now();
    const { roomId, state } = c;
    // Regie: der Fragenkatalog nur, wenn er sich geändert hat, und immer vor dem Zustand, der ihn nutzt.
    const catalog = catalogOf(state);
    if (this.#catalogSent.get(roomId) !== catalog.key) {
      this.io.to(ROOM.host(roomId)).emit(SERVER_EVENTS.catalog, catalog);
      this.#catalogSent.set(roomId, catalog.key);
    }
    this.io.to(ROOM.host(roomId)).emit(SERVER_EVENTS.state, {
      view: projectHostState(state, catalog.key),
      serverNow,
      events: c.events,
    });
    // Je Rolle eine Projektion und eine Serialisierung: Alle Spieler eines Raums bekommen dieselbe Nachricht
    // (`me` bildet der Client aus `answeringPlayerId` und `notesEditable`).
    const publicView = projectPublic(state);
    const events: DomainEvent[] = c.events.filter((e) => e.audience === 'public');
    this.io.to(ROOM.public(roomId)).emit(SERVER_EVENTS.state, { view: publicView, serverNow, events });
    this.io
      .to(ROOM.players(roomId))
      .emit(SERVER_EVENTS.state, { view: projectPlayersFrom(publicView, state), serverNow, events });
    for (const { command: cmd } of c.commands) {
      if (cmd.type === 'player.remove' && !state.players.some((p) => p.id === cmd.playerId)) {
        const target = ROOM.participant(cmd.playerId);
        this.io.to(target).emit(SERVER_EVENTS.kicked);
        this.io.in(target).disconnectSockets(true);
      }
    }
    const judged = c.commands.filter(({ command }) => command.type === 'answer.judge').length;
    if (judged > 0) await this.#pushNotesAfterJudge(state, judged);
    this.#checkActiveDisconnected(roomId, state);
  }

  /** Nach Bewertungen: die betroffenen Spieler bekommen ihre (ggf. automatisch abgehakte) Liste neu. */
  async #pushNotesAfterJudge(state: GameState, judged: number): Promise<void> {
    const players = new Set(
      (state.round?.attempts.slice(-judged) ?? []).flatMap((a) => (a.noteItemId ? [a.playerId] : [])),
    );
    for (const playerId of players) {
      const sockets = await this.io.in(ROOM.participant(playerId)).fetchSockets();
      const conn = sockets[0]?.data.conn;
      if (conn?.kind !== 'player') continue;
      const items = await this.#d.notes.get(conn.roomId, conn.participantId);
      this.io.to(ROOM.participant(playerId)).emit(SERVER_EVENTS.notes, { items });
    }
  }

  async #presence(roomId: string): Promise<void> {
    const players = await this.io.in(ROOM.players(roomId)).fetchSockets();
    const hosts = await this.io.in(ROOM.host(roomId)).fetchSockets();
    const connected = [
      ...new Set(players.flatMap((s) => (s.data.conn.kind === 'player' ? [s.data.conn.participantId] : []))),
    ];
    const payload: PresencePayload = { connected, hostConnected: hosts.length > 0 };
    this.io
      .to([ROOM.host(roomId), ROOM.players(roomId), ROOM.public(roomId)])
      .emit(SERVER_EVENTS.presence, payload);
  }

  async #onDisconnect(conn: Conn): Promise<void> {
    await this.#presence(conn.roomId);
    if (conn.kind !== 'player') return;
    const still = await this.io.in(ROOM.participant(conn.participantId)).fetchSockets();
    if (still.length > 0) return;
    const game = await this.#d.games.active(conn.roomId);
    if (game) this.#checkActiveDisconnected(conn.roomId, game.state);
  }

  /** Ist der aktive Spieler offline und `disconnectBehavior: 'skip'`, wird er nach der Gnadenfrist übersprungen. */
  #checkActiveDisconnected(roomId: string, state: GameState): void {
    const active = state.round?.activePlayerId;
    if (!active || state.config.disconnectBehavior !== 'skip' || this.#grace.has(active)) return;
    if (state.phase !== 'answering') return;
    const pending = this.io
      .in(ROOM.participant(active))
      .fetchSockets()
      .then((sockets) => {
        if (sockets.length > 0 || this.#grace.has(active)) return;
        const timer = setTimeout(() => {
          this.#grace.delete(active);
          this.#guard(this.#skipIfStillGone(roomId, active), 'disconnect skip failed');
        }, this.#d.disconnectGraceMs ?? SOCKET_LIMITS.disconnectGraceMs);
        timer.unref();
        this.#grace.set(active, timer);
      });
    this.#guard(pending, 'disconnect check failed');
  }

  async #skipIfStillGone(roomId: string, playerId: string): Promise<void> {
    const sockets = await this.io.in(ROOM.participant(playerId)).fetchSockets();
    if (sockets.length > 0) return;
    const game = await this.#d.games.active(roomId);
    if (game?.state.round?.activePlayerId !== playerId || game.state.phase !== 'answering') return;
    const command: Command = { type: 'turn.skip', expectedVersion: game.state.version };
    await this.#d.games.execute({
      roomId,
      actor: { role: 'system' },
      actorRef: null,
      actionId: crypto.randomUUID(),
      command,
    });
  }

  async #dropLink(roomId: string, kind: 'spectate' | 'display'): Promise<void> {
    const wanted = kind === 'spectate' ? 'spectator' : 'display';
    const sockets = await this.io.in(ROOM.public(roomId)).fetchSockets();
    for (const socket of sockets) if (socket.data.conn.kind === wanted) socket.disconnect(true);
  }

  async #closeRoom(roomId: string): Promise<void> {
    this.#catalogSent.delete(roomId);
    const targets = [ROOM.host(roomId), ROOM.players(roomId), ROOM.public(roomId)];
    this.io.to(targets).emit(SERVER_EVENTS.closed);
    await new Promise((r) => setTimeout(r, 50));
    this.io.in(targets).disconnectSockets(true);
  }
}
