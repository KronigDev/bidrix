import { randomUUID } from 'node:crypto';
import {
  apply,
  computeResults,
  createGame,
  type Actor,
  type Command,
  type DomainEvent,
  type GameState,
  type ScoreDelta,
  type TimerIntent,
} from '@bidrix/game-engine';
import type { ErrorCode, GameConfig, Question } from '@bidrix/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Executor, Tx } from '../db/pool.ts';
import {
  answerAttempts,
  gameEvents,
  gameHistory,
  gameSessions,
  questionSets,
  questionSetVersions,
  rooms,
  scoreTransactions,
} from '../db/schema.ts';
import { buildGameSnapshot, latestVersionWith } from '../question-sets/service.ts';
import { BoundedMap } from './bounded-map.ts';
import { markNotesUsed, resetNotesOnNewRound } from './notes.ts';
import { RoomQueue } from './queue.ts';

export type ExecuteError = ErrorCode | 'UNAVAILABLE' | 'DUPLICATE_ACTION';
export type ExecuteResult =
  { ok: true; version: number } | { ok: false; error: ExecuteError; message?: string };

export interface ExecuteInput {
  roomId: string;
  actor: Actor;
  actorRef: string | null;
  actionId: string;
  command: Command;
  now?: number;
}

export interface Committed {
  roomId: string;
  gameId: string;
  state: GameState;
  timer: TimerIntent;
  events: DomainEvent[];
  /**
   * Erfolgreiche Kommandos dieses Commits in Ausführungsreihenfolge (mehrere, wenn gleichzeitig eingetroffene
   * Kommandos eines Raums gebündelt wurden); leer bei serverseitigen Lobby-Änderungen.
   */
  commands: { command: Command; actor: Actor }[];
}

export type CommitListener = (c: Committed) => void | Promise<void>;

export interface GameServiceDeps {
  db: Db;
  now: () => number;
  random: () => number;
  log: { error(obj: unknown, msg: string): void };
}

export interface ActiveGame {
  id: string;
  state: GameState;
  questionSetVersionId: string | null;
}

/** Obergrenzen der Zwischenspeicher: Spielstände je Raum, Ergebnisse abgelehnter Kommandos je Spiel und actionId. */
const STATE_CACHE_MAX = 2_000;
const FAILURE_CACHE_MAX = 20_000;

interface Step {
  input: ExecuteInput;
  before: GameState;
  after: GameState;
  events: DomainEvent[];
  scoreDeltas: ScoreDelta[];
  timer: TimerIntent;
  now: number;
}

function roomStatusFor(state: GameState): 'finished' | 'open' | 'playing' {
  if (state.phase === 'finished') return 'finished';
  if (state.phase === 'aborted' || state.phase === 'lobby') return 'open';
  return 'playing';
}

function storedResult(r: ExecuteResult): ExecuteResult {
  return r.ok
    ? { ok: true, version: r.version }
    : { ok: false, error: r.error, ...(r.message === undefined ? {} : { message: r.message }) };
}

/** Timer-Absicht, die den aktuellen Zustand absichert: laufende Frist (neu) planen, sonst nichts. */
function timerFor(state: GameState): TimerIntent {
  const t = state.timer;
  return t?.running && t.deadlineAt !== null
    ? { kind: 'set', deadlineAt: t.deadlineAt, version: state.version }
    : { kind: 'none' };
}

/** Erneute Veröffentlichung des aktuellen Zustands ohne Ereignisse (keine doppelten Animationen). */
function republish(roomId: string, game: ActiveGame): Committed {
  return {
    roomId,
    gameId: game.id,
    state: game.state,
    timer: timerFor(game.state),
    events: [],
    commands: [],
  };
}

/**
 * Autoritativer Spielbetrieb: Warteschlange pro Raum → Transaktion mit Zeilensperre →
 * Idempotenzprüfung → Engine → Persistenz → COMMIT → erst dann Benachrichtigung.
 */
export class GameService {
  readonly queue = new RoomQueue();
  readonly #deps: GameServiceDeps;
  readonly #listeners: CommitListener[] = [];
  readonly #states = new BoundedMap<string, ActiveGame>(STATE_CACHE_MAX);
  /**
   * Abgelehnte Kommandos ändern nichts und werden nicht in `game_events` geschrieben. Für idempotente
   * Wiederholungen mit derselben actionId merkt sich der Prozess ihr Ergebnis begrenzt im Speicher.
   */
  readonly #failures = new BoundedMap<string, ExecuteResult>(FAILURE_CACHE_MAX);

  constructor(deps: GameServiceDeps) {
    this.#deps = deps;
  }

  onCommit(fn: CommitListener): void {
    this.#listeners.push(fn);
  }

  /**
   * Aktives Spiel des Raums. Der zurückgegebene Zustand kann aus dem Zwischenspeicher stammen und darf nicht
   * verändert werden.
   */
  async active(roomId: string, db: Executor = this.#deps.db): Promise<ActiveGame | null> {
    return this.#read(db, roomId, false);
  }

  /**
   * Zuletzt in diesem Prozess bestätigter Stand des aktiven Spiels, ohne Datenbankzugriff. Kann veraltet sein;
   * wer damit entscheidet, muss die Version in derselben Anweisung gegen die Datenbank prüfen.
   */
  peek(roomId: string): ActiveGame | undefined {
    return this.#states.get(roomId);
  }

  /**
   * Liest das aktive Spiel. Stimmen Spiel-ID und Version mit dem Zwischenspeicher überein, liefert PostgreSQL
   * den (großen) JSON-Zustand nicht erneut: Jede Zustandsänderung erhöht die Version, der gespeicherte Zustand
   * ist dann also identisch. Mit `lock` wird die Zeile gesperrt (`FOR UPDATE`).
   */
  async #read(db: Executor, roomId: string, lock: boolean): Promise<ActiveGame | null> {
    const cached = this.#states.get(roomId);
    const r = await db.execute<{ id: string; version: number; v: string | null; state: GameState | null }>(
      sql`select id, version, question_set_version_id as v,
            case when id = ${cached?.id ?? null}::uuid and version = ${cached?.state.version ?? null}::int
              then null else state end as state
          from ${gameSessions} where room_id = ${roomId} and status = 'active'${lock ? sql` for update` : sql``}`,
    );
    const g = r.rows[0];
    if (!g) {
      this.#states.delete(roomId);
      return null;
    }
    if (g.state === null && cached) return { ...cached, questionSetVersionId: g.v };
    const game: ActiveGame = { id: g.id, state: g.state as GameState, questionSetVersionId: g.v };
    this.#states.set(roomId, game);
    return game;
  }

  /** Legt ein neues Spiel in der Lobby an; optional mit bereits bekannten Spielern. */
  async createGameForRoom(
    tx: Executor,
    input: {
      roomId: string;
      questionSetVersionId: string;
      config: GameConfig;
      questions: Question[];
      players?: { id: string; name: string; avatarSeed: string }[];
    },
  ): Promise<GameState> {
    const now = this.#deps.now();
    let state = createGame({ id: randomUUID(), config: input.config, questions: input.questions, now });
    for (const p of input.players ?? []) {
      const r = apply(
        state,
        { type: 'player.add', playerId: p.id, name: p.name, avatarSeed: p.avatarSeed },
        { now, actor: { role: 'system' }, random: this.#deps.random, newId: randomUUID },
      );
      if (r.ok) state = r.state;
    }
    await tx.insert(gameSessions).values({
      id: state.id,
      roomId: input.roomId,
      questionSetVersionId: input.questionSetVersionId,
      state,
      version: state.version,
      status: 'active',
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });
    return state;
  }

  /**
   * Ersetzt den Lobby-Zustand serverseitig (z. B. neue Konfiguration oder neues Fragenset).
   * Läuft in der Raum-Warteschlange; `mutate` erhält den gesperrten Zustand.
   */
  async replaceLobby(
    roomId: string,
    mutate: (
      tx: Executor,
      game: ActiveGame,
    ) => Promise<{ state: GameState; questionSetVersionId?: string } | null>,
  ): Promise<GameState | null> {
    // Benachrichtigung innerhalb der Warteschlange: Broadcasts eines Raums erreichen Clients in Commit-Reihenfolge.
    const committed = await this.queue.run(roomId, async () => {
      const c = await this.#replaceLobbyTx(roomId, mutate);
      if (c) {
        await this.#notify({
          roomId,
          gameId: c.gameId,
          state: c.state,
          timer: { kind: 'none' },
          events: [],
          commands: [],
        });
      }
      return c;
    });
    return committed?.state ?? null;
  }

  #replaceLobbyTx(
    roomId: string,
    mutate: (
      tx: Executor,
      game: ActiveGame,
    ) => Promise<{ state: GameState; questionSetVersionId?: string } | null>,
  ) {
    return this.#commitAndCache(roomId, async (tx) => {
      const game = await this.#read(tx, roomId, true);
      if (!game) return null;
      const next = await mutate(tx, game);
      if (!next) return null;
      // Der Zwischenspeicher erkennt Änderungen an der Version.
      if (next.state.version <= game.state.version) throw new Error('replaceLobby muss die Version erhöhen');
      await tx
        .update(gameSessions)
        .set({
          state: next.state,
          version: next.state.version,
          updatedAt: new Date(this.#deps.now()),
          ...(next.questionSetVersionId ? { questionSetVersionId: next.questionSetVersionId } : {}),
        })
        .where(eq(gameSessions.id, game.id));
      return {
        gameId: game.id,
        state: next.state,
        cache: {
          id: game.id,
          state: next.state,
          questionSetVersionId: next.questionSetVersionId ?? game.questionSetVersionId,
        },
      };
    });
  }

  /** Transaktion; der Zwischenspeicher wird erst nach erfolgreichem COMMIT aktualisiert, bei Fehlern verworfen. */
  async #commitAndCache<T extends { cache: ActiveGame | null } | null>(
    roomId: string,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    try {
      const out = await this.#deps.db.transaction(fn);
      if (out?.cache) this.#states.set(roomId, out.cache);
      else if (out) this.#states.delete(roomId);
      return out;
    } catch (err) {
      this.#states.delete(roomId);
      throw err;
    }
  }

  /**
   * Startet das Spiel. Liegt inzwischen eine neuere veröffentlichte Version des Sets vor,
   * wird der Lobby-Snapshot vorher aktualisiert (Spieler bleiben erhalten).
   */
  async startGame(
    roomId: string,
    actorRef: string | null = null,
    opts: { actionId?: string; expectedVersion?: number } = {},
  ): Promise<ExecuteResult> {
    const before = await this.active(roomId);
    if (!before) return { ok: false, error: 'NOT_FOUND' };
    // Wiederholungen bereits ausgeführter Aktionen und Starts außerhalb der Lobby gehen direkt an execute.
    const inLobby = before.state.phase === 'lobby';
    if (inLobby && opts.expectedVersion !== undefined && opts.expectedVersion !== before.state.version) {
      const replay = await this.execute({
        roomId,
        actor: { role: 'host' },
        actorRef,
        actionId: opts.actionId ?? randomUUID(),
        command: { type: 'game.start', expectedVersion: opts.expectedVersion },
      });
      return replay;
    }
    if (!inLobby) {
      return this.execute({
        roomId,
        actor: { role: 'host' },
        actorRef,
        actionId: opts.actionId ?? randomUUID(),
        command: { type: 'game.start', expectedVersion: opts.expectedVersion ?? before.state.version },
      });
    }
    await this.replaceLobby(roomId, async (tx, game) => {
      if (game.state.phase !== 'lobby' || !game.questionSetVersionId) return null;
      if (game.state.version !== before.state.version) return null;
      const [current] = await tx
        .select({ setId: questionSetVersions.setId, no: questionSetVersions.versionNo })
        .from(questionSetVersions)
        .where(eq(questionSetVersions.id, game.questionSetVersionId));
      if (!current) return null;
      // Mit Fragenauswahl nur auf eine Version wechseln, die alle gewählten Fragen noch enthält.
      const latest = await latestVersionWith(tx, current.setId, game.state.config.questionIds ?? null);
      if (!latest || latest.no <= current.no) return null;
      const questions = await buildGameSnapshot(tx, latest.id, { shuffle: false, random: this.#deps.random });
      const fresh = createGame({
        id: game.state.id,
        config: game.state.config,
        questions,
        now: this.#deps.now(),
      });
      return {
        state: { ...fresh, players: game.state.players, version: game.state.version + 1 },
        questionSetVersionId: latest.id,
      };
    });
    const game = await this.active(roomId);
    if (!game) return { ok: false, error: 'NOT_FOUND' };
    // Eine Snapshot-Auffrischung erhöht die Version um genau 1; das gilt nicht als veraltete Ansicht.
    const refreshed = game.state.version === before.state.version + 1;
    const expected =
      opts.expectedVersion === undefined || refreshed ? game.state.version : opts.expectedVersion;
    return this.execute({
      roomId,
      actor: { role: 'host' },
      actorRef,
      actionId: opts.actionId ?? randomUUID(),
      command: { type: 'game.start', expectedVersion: expected },
    });
  }

  /** Sendet den aktuellen Zustand erneut an alle Listener (z. B. nach einem Neustart des Spiels) und räumt Timer ab. */
  async publishCurrent(roomId: string): Promise<void> {
    await this.queue.run(roomId, async () => {
      const game = await this.active(roomId);
      if (!game) return;
      await this.#notify({
        roomId,
        gameId: game.id,
        state: game.state,
        timer: { kind: 'clear' },
        events: [],
        commands: [],
      });
    });
  }

  async execute(input: ExecuteInput): Promise<ExecuteResult> {
    if (input.actor.role === 'host' && input.command.expectedVersion === undefined) {
      return {
        ok: false,
        error: 'INVALID_PAYLOAD',
        message: 'expectedVersion ist für Regie-Aktionen Pflicht',
      };
    }
    return this.queue.batch(input.roomId, 'execute', input, (items) =>
      this.#executeBatch(input.roomId, items),
    );
  }

  /**
   * Führt gleichzeitig eingetroffene Kommandos eines Raums in einer Transaktion aus: eine Zeilensperre, eine
   * Idempotenzabfrage, die Engine je Kommando in Eingangsreihenfolge (jedes sieht den Stand des vorigen), ein
   * gemeinsames COMMIT und danach ein einziger Broadcast. Die Ergebnisse sind dieselben wie bei einzelner
   * Ausführung; scheitert die Transaktion, ist keines der Kommandos ausgeführt.
   */
  async #executeBatch(roomId: string, inputs: ExecuteInput[]): Promise<ExecuteResult[]> {
    const results: ExecuteResult[] = inputs.map(() => ({ ok: false, error: 'NOT_FOUND' }));
    const failed: [string, ExecuteResult][] = [];
    let out: { committed: Committed | null; cache: ActiveGame | null } | null;
    try {
      out = await this.#commitAndCache(roomId, async (tx) => {
        const game = await this.#read(tx, roomId, true);
        if (!game) return null;
        const actionIds = [...new Set(inputs.map((i) => i.actionId))];
        const prior = await tx
          .select({ actionId: gameEvents.actionId, result: gameEvents.result })
          .from(gameEvents)
          .where(and(eq(gameEvents.gameId, game.id), inArray(gameEvents.actionId, actionIds)));
        const known = new Map(prior.map((p) => [p.actionId, storedResult(p.result as ExecuteResult)]));
        let state = game.state;
        const steps: Step[] = [];
        let replayed = false;
        for (const [i, input] of inputs.entries()) {
          const seen = known.get(input.actionId) ?? this.#failures.get(`${game.id}:${input.actionId}`);
          if (seen) {
            results[i] = seen;
            if (seen.ok) replayed = true;
            continue;
          }
          // Ein beendetes Spiel ist nicht mehr aktiv; einzeln ausgeführt fänden spätere Kommandos es nicht.
          if (state.phase === 'finished' || state.phase === 'aborted') continue;
          const now = input.now ?? this.#deps.now();
          const r = apply(state, input.command, {
            now,
            actor: input.actor,
            random: this.#deps.random,
            newId: randomUUID,
          });
          if (!r.ok) {
            const f: ExecuteResult = {
              ok: false,
              error: r.error,
              ...(r.message ? { message: r.message } : {}),
            };
            results[i] = f;
            known.set(input.actionId, f);
            failed.push([`${game.id}:${input.actionId}`, f]);
            continue;
          }
          steps.push({
            input,
            before: state,
            after: r.state,
            events: r.events,
            scoreDeltas: r.scoreDeltas,
            timer: r.timer,
            now,
          });
          state = r.state;
          const ok: ExecuteResult = { ok: true, version: r.state.version };
          results[i] = ok;
          known.set(input.actionId, ok);
        }
        const last = steps.at(-1);
        // Wiederholung einer erfolgreichen Aktion: Der erste Versuch kann committet haben, ohne dass Broadcast und
        // Timer stattfanden (mehrdeutiges COMMIT). Ohne neue Schritte den aktuellen Stand erneut veröffentlichen.
        if (!last) return { committed: replayed ? republish(roomId, game) : null, cache: game };

        const inserted = await tx
          .insert(gameEvents)
          .values(
            steps.map((st) => ({
              gameId: game.id,
              version: st.after.version,
              actionId: st.input.actionId,
              actorType: st.input.actor.role,
              actorId: st.input.actorRef,
              commandType: st.input.command.type.slice(0, 40),
              payload: st.input.command,
              result: { ok: true, version: st.after.version, events: st.events },
              createdAt: new Date(st.now),
            })),
          )
          .returning({ id: gameEvents.id, actionId: gameEvents.actionId });
        const eventIds = new Map(inserted.map((e) => [e.actionId, e.id]));
        await this.#persist(tx, roomId, game, state, last.now);
        const deltas = steps.flatMap((st) =>
          st.scoreDeltas
            .filter((d) => d.delta !== 0)
            .map((d) => ({
              gameId: game.id,
              playerId: d.playerId,
              delta: d.delta,
              reason: d.reason,
              roundIndex: d.roundIndex,
              attemptId: d.attemptId,
              eventId: eventIds.get(st.input.actionId) ?? null,
              createdAt: new Date(st.now),
            })),
        );
        if (deltas.length > 0) await tx.insert(scoreTransactions).values(deltas);
        await this.#upsertAttempts(tx, game.id, steps);
        for (const st of steps) {
          await markNotesUsed(tx, game.id, st.before, st.after);
          await resetNotesOnNewRound(tx, game.id, st.before, st.after);
        }
        // Jede Absicht außer `none` ersetzt den Timer; maßgeblich ist also die letzte.
        const timer = steps.reduce<TimerIntent>((t, st) => (st.timer.kind === 'none' ? t : st.timer), {
          kind: 'none',
        });
        const stillActive = state.phase !== 'finished' && state.phase !== 'aborted';
        return {
          committed: {
            roomId,
            gameId: game.id,
            state,
            timer,
            events: steps.flatMap((st) => st.events),
            commands: steps.map((st) => ({ command: st.input.command, actor: st.input.actor })),
          },
          cache: stillActive ? { ...game, state } : null,
        };
      });
    } catch (err) {
      this.#deps.log.error(
        { err, roomId, commands: inputs.map((i) => i.command.type) },
        'game command failed',
      );
      return inputs.map(() => ({ ok: false, error: 'UNAVAILABLE' }));
    }
    for (const [key, f] of failed) this.#failures.set(key, f);
    if (out?.committed) await this.#notify(out.committed);
    return results;
  }

  async #persist(
    tx: Executor,
    roomId: string,
    game: ActiveGame,
    state: GameState,
    now: number,
  ): Promise<void> {
    const status = state.phase === 'finished' ? 'finished' : state.phase === 'aborted' ? 'aborted' : 'active';
    await tx
      .update(gameSessions)
      .set({
        state,
        version: state.version,
        status,
        updatedAt: new Date(now),
        ...(status === 'active' ? {} : { finishedAt: new Date(now) }),
      })
      .where(eq(gameSessions.id, game.id));
    // Der Raumstatus folgt der Phase; geschrieben wird nur, wenn er sich dadurch ändert.
    const roomStatus = roomStatusFor(state);
    if (roomStatus !== roomStatusFor(game.state)) {
      await tx
        .update(rooms)
        .set({ status: roomStatus, updatedAt: new Date(now) })
        .where(and(eq(rooms.id, roomId), sql`${rooms.status} <> 'closed'`));
    }
    if (status === 'finished') await this.#writeHistory(tx, roomId, game, state, now);
  }

  async #writeHistory(
    tx: Executor,
    roomId: string,
    game: ActiveGame,
    state: GameState,
    now: number,
  ): Promise<void> {
    const [info] = await tx
      .select({ roomName: rooms.name, hostUserId: rooms.hostUserId, title: questionSets.title })
      .from(rooms)
      .leftJoin(questionSets, eq(questionSets.id, rooms.questionSetId))
      .where(eq(rooms.id, roomId));
    await tx.insert(gameHistory).values({
      gameId: game.id,
      roomName: info?.roomName ?? '',
      questionSetTitle: info?.title ?? '',
      hostUserId: info?.hostUserId ?? null,
      playedAt: new Date(now),
      mode: state.config.mode,
      rounds: state.roundsPlayed,
      results: computeResults(state),
    });
  }

  async #notify(c: Committed): Promise<void> {
    for (const fn of this.#listeners) {
      try {
        await fn(c);
      } catch (err) {
        this.#deps.log.error({ err, roomId: c.roomId }, 'post-commit hook failed');
      }
    }
  }

  /** Schreibt nur Versuche, die in diesen Schritten neu sind oder deren Wertung sich geändert hat. */
  async #upsertAttempts(tx: Executor, gameId: string, steps: Step[]): Promise<void> {
    const changed = new Map<string, typeof answerAttempts.$inferInsert>();
    for (const st of steps) {
      const round = st.after.round;
      if (!round || round.attempts.length === 0) continue;
      const prev = st.before.round?.index === round.index ? st.before.round.attempts : [];
      const prevById = new Map(prev.map((a) => [a.id, a]));
      for (const a of round.attempts) {
        const p = prevById.get(a.id);
        if (p?.verdict === a.verdict && p.answerId === a.answerId && p.points === a.points) continue;
        changed.set(a.id, {
          id: a.id,
          gameId,
          playerId: a.playerId,
          roundIndex: round.index,
          text: a.text.slice(0, 200),
          source: a.source,
          verdict: a.verdict,
          answerId: a.answerId,
          points: a.points,
          at: new Date(a.at),
        });
      }
    }
    if (changed.size === 0) return;
    await tx
      .insert(answerAttempts)
      .values([...changed.values()])
      .onConflictDoUpdate({
        target: answerAttempts.id,
        set: {
          verdict: sql`excluded.verdict`,
          answerId: sql`excluded.answer_id`,
          points: sql`excluded.points`,
        },
      });
  }
}
