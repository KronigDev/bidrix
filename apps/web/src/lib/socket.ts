import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  SOCKET_PATH,
  type CatalogPayload,
  type CommandAck,
  type HandshakeAuth,
  type NotesAck,
  type PresencePayload,
  type TeamNotesAck,
  type TeamNotesOpPayload,
  type TeamNotesState,
  type TimeSyncAck,
} from '@bidrix/shared';
import type { PlayersView, PlayerView } from '@bidrix/game-engine';
import { io } from 'socket.io-client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { offsetFromSamples, type ClockSample } from './clock.ts';
import type { NoteItem } from './notes.ts';
import { TeamNotesStore } from './team-notes.ts';
import { uuid } from './uuid.ts';

/** Minimaler Socket-Vertrag – Socket.IO im Browser, ein Fake in Tests. */
export interface SocketLike {
  on(event: string, fn: (...args: never[]) => void): void;
  emit(event: string, ...args: unknown[]): void;
  disconnect(): void;
  active?: boolean;
}
export type SocketFactory = (opts: { path: string; auth: HandshakeAuth }) => SocketLike;

export type GameAuth =
  { kind: 'host' | 'player'; roomId: string } | { kind: 'spectator' | 'display'; token: string };
export type ConnStatus = 'connecting' | 'live' | 'reconnecting' | 'closed' | 'kicked' | 'replaced' | 'denied';
export interface GameEvent {
  type: string;
  [k: string]: unknown;
}
export interface GameSnapshot<V> {
  view: V | null;
  status: ConnStatus;
  presence: PresencePayload;
  events: GameEvent[];
  serverOffsetMs: number;
  notesIn: NoteItem[] | null;
}
export interface ClientOptions {
  connect?: SocketFactory;
  ackTimeoutMs?: number;
  /** Proben je Zeitabgleich; 0 schaltet ihn ab (Tests). */
  syncSamples?: number;
  syncIntervalMs?: number;
  now?: () => number;
  /** false: Verbindung erst mit start() aufbauen (React-Hook). */
  autoStart?: boolean;
}
export type Command = { type: string } & Record<string, unknown>;

const TERMINAL: ConnStatus[] = ['closed', 'kicked', 'replaced', 'denied'];
const TIMEOUT = Symbol('timeout');
const EMPTY_PRESENCE: PresencePayload = { connected: [], hostConnected: false };

const defaultFactory: SocketFactory = ({ path, auth }) =>
  io({ path, auth, withCredentials: true, transports: ['websocket', 'polling'] });

function handshake(auth: GameAuth): HandshakeAuth {
  return 'roomId' in auth ? { kind: auth.kind, roomId: auth.roomId } : { kind: auth.kind, token: auth.token };
}

/**
 * Verbindung zu einem Spielraum. Hält den zuletzt bestätigten Zustand (geordnet nach `version`, neues Spiel setzt zurück),
 * Präsenz, Ereignisse und den Uhrversatz. Kommandos werden mit stabiler `actionId` bis zu zweimal wiederholt.
 */
/** Spieler-/Publikumsansichten tragen `gameId`, die Host-Ansicht (Engine-Zustand) `id`. */
export interface VersionedView {
  version: number;
  gameId?: string;
  id?: string;
}

const gameKey = (v: VersionedView) => v.gameId ?? v.id;

/** So viele Fragenkataloge hält der Client vor (der Server sendet nur bei Änderung). */
const CATALOGS_KEPT = 4;

interface WireState {
  view: VersionedView & { catalogKey?: string };
  serverNow: number;
  events?: GameEvent[];
  playerId?: string;
}

/**
 * Spieler: Der Server sendet allen Mitgliedern einer Seite dieselbe Ansicht (`PlayersView`); `me` entsteht hier durch
 * reine Zuordnung wie `playerViewOf` in der Engine (ein Test prüft die Gleichheit). Offene Beweisversuche bleiben
 * nur für die eigene Seite erhalten.
 */
export function composePlayerView(view: PlayersView, playerId: string): PlayerView {
  const sideId = view.players.find((p) => p.id === playerId)?.sideId ?? null;
  const own = sideId === null ? undefined : view.pendingProofsBySide[sideId];
  const b = view.bidding;
  const canBid = view.phase === 'bidding' && sideId !== null && b !== null && b.turnSideId === sideId;
  return {
    ...view,
    pendingProofsBySide: sideId !== null && own ? { [sideId]: own } : {},
    me: {
      playerId,
      sideId,
      canBid,
      canPass: canBid && b.highBid !== null,
      canSubmitProof: view.phase === 'proving' && sideId !== null && view.proving?.sideId === sideId,
      minBid: b?.minNextBid ?? null,
      maxBid: b?.maxBid ?? null,
      notesEditable: {
        private: view.notesEditable.private,
        team: view.notesEditable.team && sideId !== null,
      },
    },
  };
}

/** Team, dessen gemeinsame Liste der Spieler gerade sieht (`null`: Einzelmodus, nur private Listen, kein Team). */
export function teamListOf(v: PlayerView): string | null {
  return v.config.teamMode === 'teams' && v.config.listMode !== 'private_only' ? v.me.sideId : null;
}

export class GameClient<V extends VersionedView> {
  readonly #auth: GameAuth;
  readonly #factory: SocketFactory;
  #socket: SocketLike | null = null;
  readonly #opts: Required<Omit<ClientOptions, 'connect' | 'autoStart'>>;
  readonly #subs = new Set<() => void>();
  #snap: GameSnapshot<V> = {
    view: null,
    status: 'connecting',
    presence: EMPTY_PRESENCE,
    events: [],
    serverOffsetMs: 0,
    notesIn: null,
  };
  #syncTimer: ReturnType<typeof setInterval> | null = null;
  #closed = false;
  /** Regie: Fragenkataloge nach Schlüssel und ein Zustand, dessen Katalog noch nicht angekommen ist. */
  readonly #catalogs = new Map<string, CatalogPayload['questions']>();
  #parked: WireState | null = null;
  /** Spieler: eigene Teilnehmer-ID aus dem ersten Zustand nach dem Verbinden. */
  #playerId: string | null = null;
  /** Spieler: gemeinsame Teamliste der eigenen Seite. */
  readonly teamNotes = new TeamNotesStore((p) => this.#sendTeamOp(p));

  constructor(auth: GameAuth, factory: SocketFactory = defaultFactory, opts: ClientOptions = {}) {
    this.#auth = auth;
    this.#opts = {
      ackTimeoutMs: opts.ackTimeoutMs ?? 5000,
      syncSamples: opts.syncSamples ?? 5,
      syncIntervalMs: opts.syncIntervalMs ?? 30_000,
      now: opts.now ?? Date.now,
    };
    this.#factory = factory;
    if (opts.autoStart !== false) this.start();
  }

  /** Baut die Verbindung (erneut) auf – idempotent. */
  start(): void {
    if (this.#socket) return;
    this.#closed = false;
    this.#socket = this.#factory({ path: SOCKET_PATH, auth: handshake(this.#auth) });
    this.#wire(this.#socket);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.#subs.add(fn);
    return () => {
      this.#subs.delete(fn);
    };
  };
  getSnapshot = (): GameSnapshot<V> => this.#snap;

  #set(patch: Partial<GameSnapshot<V>>): void {
    this.#snap = { ...this.#snap, ...patch };
    for (const fn of this.#subs) fn();
  }

  #terminal(status: ConnStatus): void {
    this.#set({ status });
  }

  #wire(s: SocketLike): void {
    s.on('connect', () => {
      if (TERMINAL.includes(this.#snap.status)) return;
      this.#set({ status: 'live' });
      void this.syncTime();
      if (this.#opts.syncSamples > 0 && !this.#syncTimer) {
        this.#syncTimer = setInterval(() => void this.syncTime(), this.#opts.syncIntervalMs);
      }
    });
    s.on('disconnect', (reason: string) => {
      if (TERMINAL.includes(this.#snap.status) || this.#closed) return;
      this.#set({ status: reason === 'io server disconnect' ? 'denied' : 'reconnecting' });
    });
    s.on('connect_error', () => {
      if (TERMINAL.includes(this.#snap.status)) return;
      this.#set({ status: s.active === false ? 'denied' : 'reconnecting' });
    });
    s.on(SERVER_EVENTS.state, (payload: WireState) => {
      this.#onState(payload);
    });
    s.on(SERVER_EVENTS.catalog, (c: CatalogPayload) => {
      this.#catalogs.delete(c.key);
      this.#catalogs.set(c.key, c.questions);
      for (const key of this.#catalogs.keys()) {
        if (this.#catalogs.size <= CATALOGS_KEPT) break;
        this.#catalogs.delete(key);
      }
      const parked = this.#parked;
      if (parked?.view.catalogKey === c.key) {
        this.#parked = null;
        this.#onState(parked);
      }
    });
    s.on(SERVER_EVENTS.presence, (p: PresencePayload) => {
      this.#set({ presence: p });
    });
    s.on(SERVER_EVENTS.notes, (p: { items: NoteItem[] }) => {
      this.#set({ notesIn: p.items });
    });
    s.on(SERVER_EVENTS.teamNotes, (p: TeamNotesState) => {
      this.teamNotes.receive(p);
    });
    s.on(SERVER_EVENTS.closed, () => {
      this.#terminal('closed');
    });
    s.on(SERVER_EVENTS.kicked, () => {
      this.#terminal('kicked');
    });
    s.on(SERVER_EVENTS.replaced, () => {
      this.#terminal('replaced');
    });
  }

  /**
   * Übernimmt einen Zustand (geordnet nach `version`, neues Spiel setzt zurück) samt Ereignissen des Commits.
   * Regie-Zustände kommen ohne Fragen und verweisen per `catalogKey` auf einen getrennt gesendeten Katalog.
   */
  #onState(payload: WireState): void {
    const { catalogKey, ...rest } = payload.view;
    let v = rest as unknown as V;
    if (catalogKey !== undefined) {
      const questions = this.#catalogs.get(catalogKey);
      if (!questions) {
        this.#parked = payload;
        return;
      }
      v = { ...rest, questions } as unknown as V;
    } else if (this.#auth.kind === 'player') {
      if (payload.playerId) {
        this.#playerId = payload.playerId;
        this.teamNotes.setPlayer(payload.playerId);
      }
      if (this.#playerId === null) {
        // Ein Broadcast kann vor dem ersten eigenen Zustand ankommen; er wartet auf die Teilnehmer-ID.
        this.#parked = payload;
        return;
      }
      v = composePlayerView(rest as unknown as PlayersView, this.#playerId) as unknown as V;
      const parked = this.#parked;
      if (parked && parked !== payload) {
        this.#parked = null;
        this.#apply(v, payload.events ?? []);
        this.#onState(parked);
        return;
      }
    }
    this.#apply(v, payload.events ?? []);
  }

  #apply(v: V, events: GameEvent[]): void {
    const cur = this.#snap.view;
    const sameGame = cur !== null && gameKey(cur) === gameKey(v);
    // Neues Spiel im selben Raum: das Ereignislog des vorherigen gilt nicht mehr.
    const log = cur === null || sameGame ? [...this.#snap.events, ...events].slice(-50) : events.slice(-50);
    if (sameGame && v.version < cur.version) {
      if (events.length > 0) this.#set({ events: log });
      return;
    }
    this.#set({ view: v, events: log });
    // Erst nach dem Zustand: die Teamliste gehört immer zur Seite des zuletzt übernommenen Zustands.
    if (this.#auth.kind === 'player') {
      const pv = v as unknown as PlayerView;
      this.teamNotes.scope(pv.gameId, teamListOf(pv));
    }
  }

  #ask<T>(event: string, payload?: unknown): Promise<T | typeof TIMEOUT> {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        done = true;
        resolve(TIMEOUT);
      }, this.#opts.ackTimeoutMs);
      const cb = (ack: T) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(ack);
      };
      const sock = this.#socket;
      if (!sock) {
        done = true;
        clearTimeout(timer);
        resolve(TIMEOUT);
        return;
      }
      if (payload === undefined) sock.emit(event, cb);
      else sock.emit(event, payload, cb);
    });
  }

  async send(command: Command): Promise<CommandAck> {
    const view = this.#snap.view;
    const cmd =
      this.#auth.kind === 'host' && command.expectedVersion === undefined && view
        ? { ...command, expectedVersion: view.version }
        : command;
    const payload = { actionId: uuid(), command: cmd };
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await this.#ask<CommandAck>(CLIENT_EVENTS.command, payload);
      if (r !== TIMEOUT) return r;
    }
    return { ok: false, error: 'TIMEOUT' };
  }

  async saveNotes(items: NoteItem[]): Promise<NotesAck> {
    // Offline nicht puffern: sonst kommen alle Stände auf einmal und laufen ins Ratenlimit.
    // Nach der Wiederverbindung schickt der Server seine Liste; useNotes speichert dann den lokalen Stand.
    if (this.#snap.status !== 'live') return { ok: false, error: 'TIMEOUT' };
    const r = await this.#ask<NotesAck>(CLIENT_EVENTS.notes, { items });
    return r === TIMEOUT ? { ok: false, error: 'TIMEOUT' } : r;
  }

  /** Eine Operation auf der Teamliste; ohne Verbindung sofort abgelehnt (kein Puffern, keine Wiederholung). */
  async #sendTeamOp(payload: TeamNotesOpPayload): Promise<TeamNotesAck> {
    if (this.#snap.status !== 'live') return { ok: false, error: 'TIMEOUT' };
    const r = await this.#ask<TeamNotesAck>(CLIENT_EVENTS.teamNotes, payload);
    return r === TIMEOUT ? { ok: false, error: 'TIMEOUT' } : r;
  }

  async syncTime(): Promise<void> {
    const samples: ClockSample[] = [];
    for (let i = 0; i < this.#opts.syncSamples; i++) {
      const sentAt = this.#opts.now();
      const r = await this.#ask<TimeSyncAck>(CLIENT_EVENTS.timeSync);
      if (r === TIMEOUT || this.#closed) return;
      samples.push({ sentAt, receivedAt: this.#opts.now(), serverNow: r.serverNow });
    }
    if (samples.length > 0) this.#set({ serverOffsetMs: offsetFromSamples(samples) });
  }

  close(): void {
    this.#closed = true;
    if (this.#syncTimer) clearInterval(this.#syncTimer);
    this.#syncTimer = null;
    this.#socket?.disconnect();
    this.#socket = null;
  }
}

export interface GameSocketApi<V> extends GameSnapshot<V> {
  send: (command: Command) => Promise<CommandAck>;
  saveNotes: (items: NoteItem[]) => Promise<NotesAck>;
  /** Nur Spieler: gemeinsame Teamliste der eigenen Seite. */
  teamNotes: TeamNotesStore;
}

/** React-Hook um GameClient; baut die Verbindung beim Mount auf und schließt sie beim Unmount. */
export function useGameSocket<V extends VersionedView>(
  auth: GameAuth,
  opts: ClientOptions = {},
): GameSocketApi<V> {
  const key = 'roomId' in auth ? `${auth.kind}:${auth.roomId}` : `${auth.kind}:${auth.token}`;
  // Verbindung hängt nur an Art und Raum/Token.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const client = useMemo(() => new GameClient<V>(auth, opts.connect, { ...opts, autoStart: false }), [key]);
  useEffect(() => {
    client.start();
    return () => {
      client.close();
    };
  }, [client]);
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  return {
    ...snap,
    send: (c) => client.send(c),
    saveNotes: (items) => client.saveNotes(items),
    teamNotes: client.teamNotes,
  };
}
