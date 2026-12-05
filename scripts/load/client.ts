/**
 * Simulierte Browser für den Lasttest: Cookies, CSRF und Origin wie im echten Client, dazu ein
 * Socket.IO-Client, der den jeweils neuesten Spielstand mitführt.
 */
import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';

const ACK_TIMEOUT_MS = 15_000;

export class HttpClient {
  readonly #origin: string;
  readonly #base: string;
  readonly #ip: string | null;
  readonly #jar = new Map<string, string>();

  /** `base` ist die Adresse, über die verbunden wird; `origin` die öffentliche Origin (Header). */
  constructor(origin: string, base: string, ip: string | null = null) {
    this.#origin = origin;
    this.#base = base;
    this.#ip = ip;
  }

  cookieHeader(): string {
    return [...this.#jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  #headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      origin: this.#origin,
      ...(this.#jar.size > 0 ? { cookie: this.cookieHeader() } : {}),
      ...(this.#ip ? { 'x-forwarded-for': this.#ip } : {}),
      ...extra,
    };
  }

  #store(res: Response): void {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const eq = pair?.indexOf('=') ?? -1;
      if (!pair || eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === '') this.#jar.delete(name);
      else this.#jar.set(name, value);
    }
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const extra: Record<string, string> = {};
    if (method !== 'GET') {
      const csrf = await this.request<{ token: string }>('GET', '/api/session/csrf');
      extra['x-bidrix-csrf'] = csrf.token;
      if (body !== undefined) extra['content-type'] = 'application/json';
    }
    const res = await fetch(`${this.#base}${path}`, {
      method,
      headers: this.#headers(extra),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    this.#store(res);
    if (!res.ok) throw new Error(`${method} ${path} → ${String(res.status)} ${await res.text()}`);
    return (res.status === 204 ? null : await res.json()) as T;
  }
}

export type CommandAck = { ok: true; version: number } | { ok: false; error: string; message?: string };

interface VersionWaiter {
  version: number;
  resolve: (t: number) => void;
}

/** Eine Socket-Verbindung mit dem jeweils letzten Zustand und Wartefunktionen auf Versionen. */
export class LiveClient<V extends { version: number }> {
  readonly socket: Socket;
  view: V | null = null;
  #waiters: VersionWaiter[] = [];

  /** Regie: Fragenkataloge nach Schlüssel; ein Zustand mit noch unbekanntem Katalog wartet in `#parked`. */
  readonly #catalogs = new Map<string, unknown[]>();
  #parked: (V & { catalogKey?: string }) | null = null;

  private constructor(socket: Socket) {
    this.socket = socket;
    socket.on('game:catalog', (c: { key: string; questions: unknown[] }) => {
      this.#catalogs.set(c.key, c.questions);
      const parked = this.#parked;
      if (parked?.catalogKey === c.key) {
        this.#parked = null;
        this.#accept(parked);
      }
    });
    socket.on('game:state', (m: { view: V & { catalogKey?: string } }) => {
      this.#accept(m.view);
    });
  }

  #accept(wire: V & { catalogKey?: string }): void {
    const t = performance.now();
    const { catalogKey, ...rest } = wire;
    let view = wire as V;
    if (catalogKey !== undefined) {
      const questions = this.#catalogs.get(catalogKey);
      if (!questions) {
        this.#parked = wire;
        return;
      }
      view = { ...rest, questions } as unknown as V;
    }
    this.view = view;
    this.#waiters = this.#waiters.filter((w) => {
      if (view.version < w.version) return true;
      w.resolve(t);
      return false;
    });
  }

  static connect<V extends { version: number }>(
    base: string,
    origin: string,
    auth: Record<string, unknown>,
    cookie: string,
    /** Sieht jede eingehende Nachricht ab der ersten (vor dem Verbinden registriert). */
    onEvent?: (event: string, ...args: unknown[]) => void,
  ): Promise<LiveClient<V>> {
    return new Promise((resolve, reject) => {
      const socket = io(base, {
        path: '/socket.io',
        transports: ['websocket'],
        reconnection: false,
        timeout: 30_000,
        auth,
        extraHeaders: { origin, cookie },
      });
      if (onEvent) socket.onAny(onEvent);
      const client = new LiveClient<V>(socket);
      socket.once('connect', () => {
        resolve(client);
      });
      socket.once('connect_error', (e) => {
        socket.disconnect();
        reject(e);
      });
    });
  }

  /** Löst mit dem Empfangszeitpunkt (performance.now) aus, sobald Version ≥ `version` vorliegt. */
  waitVersion(version: number, timeoutMs = ACK_TIMEOUT_MS): Promise<number> {
    if (this.view && this.view.version >= version) return Promise.resolve(performance.now());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiters = this.#waiters.filter((w) => w !== waiter);
        reject(new Error(`STATE_TIMEOUT v${String(version)}`));
      }, timeoutMs);
      const waiter: VersionWaiter = {
        version,
        resolve: (t) => {
          clearTimeout(timer);
          resolve(t);
        },
      };
      this.#waiters.push(waiter);
    });
  }

  async command(command: Record<string, unknown>): Promise<CommandAck> {
    return (await this.socket
      .timeout(ACK_TIMEOUT_MS)
      .emitWithAck('game:command', { actionId: randomUUID(), command })) as CommandAck;
  }

  async notes(items: unknown[]): Promise<{ ok: boolean; error?: string }> {
    return (await this.socket.timeout(ACK_TIMEOUT_MS).emitWithAck('notes:update', { items })) as {
      ok: boolean;
      error?: string;
    };
  }

  async teamNotes(op: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    return (await this.socket.timeout(ACK_TIMEOUT_MS).emitWithAck('team-notes:op', { op })) as {
      ok: boolean;
      error?: string;
    };
  }

  close(): void {
    this.socket.disconnect();
  }
}
