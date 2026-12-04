import { randomUUID } from 'node:crypto';
import type { HostView, PlayerView } from '@bidrix/game-engine';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { Browser, createUser, loggedIn, ORIGIN, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { WAIT_MS } from './helpers/timing.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let url: string;
let host: Browser;
let admin: Browser;
let setId: string;
const sockets: Socket[] = [];

type StateMsg<V> = { view: V; serverNow: number };
type Ack = { ok: boolean; error?: string; version?: number };
interface Room {
  id: string;
  code: string;
  spectatorToken: string;
  displayToken: string;
}

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  url = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;
  await createUser(t, 'host', 'moderator');
  await createUser(t, 'boss', 'admin');
  host = await loggedIn(app, 'host');
  admin = await loggedIn(app, 'boss');
  setId = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
  await host.post(`/api/question-sets/${setId}/publish`);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const s of sockets.splice(0)) s.disconnect();
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

async function room(owner = host, set = setId, extra: Record<string, unknown> = {}): Promise<Room> {
  const r = await owner.post('/api/rooms', {
    name: 'Lebenszyklus',
    questionSetId: set,
    config: {},
    spectatorsEnabled: true,
    ...extra,
  });
  return r.json<{ room: Room }>().room;
}

let ipn = 0;
async function join(r: Room, name: string): Promise<{ browser: Browser; id: string }> {
  ipn++;
  const b = new Browser(app, `10.80.0.${String(ipn)}`);
  const res = await b.post(`/api/join/${r.code}`, { name, avatarSeed: name });
  return { browser: b, id: res.json<{ participantId: string }>().participantId };
}

function open(
  auth: Record<string, unknown>,
  cookie: string | null,
): Promise<{ socket: Socket; first: unknown }> {
  return new Promise((resolve, reject) => {
    const socket = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth,
      extraHeaders: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    });
    sockets.push(socket);
    socket.once('game:state', (first: unknown) => {
      resolve({ socket, first });
    });
    socket.once('connect_error', reject);
  });
}

function next<T>(socket: Socket, event: string, timeout = WAIT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`timeout waiting for ${event}`));
    }, timeout);
    socket.once(event, (msg: T) => {
      clearTimeout(timer);
      resolve(msg);
    });
  });
}

function command(socket: Socket, cmd: Record<string, unknown>): Promise<Ack> {
  return socket.timeout(WAIT_MS).emitWithAck('game:command', { actionId: randomUUID(), command: cmd });
}

function svc() {
  if (!app.bidrix) throw new Error('services missing');
  return app.bidrix;
}

const version = (first: unknown) => (first as StateMsg<HostView>).view.version;

describe('database errors outside game commands', () => {
  test('a failing notes save is acknowledged as UNAVAILABLE and the server keeps running', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    vi.spyOn(svc().notes, 'update').mockRejectedValueOnce(new Error('db down'));
    const ack: unknown = await p.socket
      .timeout(WAIT_MS)
      .emitWithAck('notes:update', { items: [{ id: randomUUID(), text: 'x', used: false }] });
    expect(ack).toEqual({ ok: false, error: 'UNAVAILABLE' });
    expect((await app.inject({ url: '/api/health' })).statusCode).toBe(200);
  });

  test('a failing state lookup during connect or disconnect does not crash', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const spy = vi.spyOn(svc().games, 'active').mockRejectedValue(new Error('db down'));
    const s = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth: { kind: 'player', roomId: r.id },
      extraHeaders: { origin: ORIGIN, cookie: anna.browser.cookieHeader() },
    });
    sockets.push(s);
    await next(s, 'connect');
    s.disconnect();
    await new Promise((res) => setTimeout(res, 150));
    expect(spy).toHaveBeenCalled();
  });

  test('a failing command lookup is acknowledged as UNAVAILABLE', async () => {
    const r = await room();
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    vi.spyOn(svc().games, 'startGame').mockRejectedValueOnce(new Error('db down'));
    vi.spyOn(svc().games, 'execute').mockRejectedValueOnce(new Error('db down'));
    expect(await command(h.socket, { type: 'game.start', expectedVersion: version(h.first) })).toEqual({
      ok: false,
      error: 'UNAVAILABLE',
    });
  });
});

describe('host checks during a database outage', () => {
  test('a transient database error neither disconnects the host nor stops the check for other hosts', async () => {
    const a = await room();
    const b = await room();
    const ha = await open({ kind: 'host', roomId: a.id }, host.cookieHeader());
    const hb = await open({ kind: 'host', roomId: b.id }, host.cookieHeader());
    const rooms = svc().rooms;
    const original = rooms.hostRoom.bind(rooms);
    const spy = vi
      .spyOn(rooms, 'hostRoom')
      .mockImplementation((actor, id) =>
        id === a.id ? Promise.reject(new Error('db down')) : original(actor, id),
      );
    // Raum b wird zwischendurch geschlossen: dessen Regie muss trotz des Fehlers bei Raum a getrennt werden.
    await t.db.pool.query("UPDATE bidrix.rooms SET status = 'closed' WHERE id = $1", [b.id]);
    const bGone = next<unknown>(hb.socket, 'disconnect');
    await expect(svc().realtime.revalidateHosts()).resolves.toBeUndefined();
    await bGone;
    expect(ha.socket.connected).toBe(true);
    // Die Sitzung ist über eine Minute alt: Der Schnellweg übergibt an die volle Prüfung, die auf den Fehler trifft.
    await t.db.pool.query("UPDATE bidrix.sessions SET last_seen_at = now() - interval '2 minutes'");
    expect(await command(ha.socket, { type: 'game.start', expectedVersion: version(ha.first) })).toEqual({
      ok: false,
      error: 'UNAVAILABLE',
    });
    expect(ha.socket.connected).toBe(true);
    spy.mockRestore();
    expect(
      await command(ha.socket, { type: 'game.start', expectedVersion: version(ha.first) }),
    ).toMatchObject({
      ok: false,
      error: 'NOT_ENOUGH_PLAYERS',
    });
  });
  test('a database error in the quick host check answers UNAVAILABLE and keeps the host connected', async () => {
    const a = await room();
    const ha = await open({ kind: 'host', roomId: a.id }, host.cookieHeader());
    const spy = vi.spyOn(t.db.db, 'select').mockImplementationOnce(() => {
      throw new Error('db down');
    });
    expect(await command(ha.socket, { type: 'game.start', expectedVersion: version(ha.first) })).toEqual({
      ok: false,
      error: 'UNAVAILABLE',
    });
    spy.mockRestore();
    expect(ha.socket.connected).toBe(true);
  });
});

describe('revoked host sessions', () => {
  test('logging out disconnects the host socket', async () => {
    const me = await loggedIn(app, 'host');
    const r = await room(me);
    const h = await open({ kind: 'host', roomId: r.id }, me.cookieHeader());
    const gone = next<unknown>(h.socket, 'disconnect');
    await me.post('/api/auth/logout');
    await gone;
  });

  test('disabling a moderator disconnects their control sockets', async () => {
    const id = await createUser(t, `victim${String(ipn++)}`, 'moderator');
    const [u] = (
      await t.db.pool.query<{ username: string }>('SELECT username FROM bidrix.users WHERE id = $1', [id])
    ).rows;
    const victim = await loggedIn(app, u?.username ?? '');
    const own = (await victim.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    await victim.post(`/api/question-sets/${own}/publish`);
    const r = await room(victim, own);
    const h = await open({ kind: 'host', roomId: r.id }, victim.cookieHeader());
    const gone = next<unknown>(h.socket, 'disconnect');
    expect((await admin.request('PATCH', `/api/admin/users/${id}`, { disabled: true })).statusCode).toBe(200);
    await gone;
  });

  test('an account with a pending password change cannot control rooms over the socket', async () => {
    const id = await createUser(t, `otp${String(ipn++)}`, 'moderator');
    const [u] = (
      await t.db.pool.query<{ username: string }>('SELECT username FROM bidrix.users WHERE id = $1', [id])
    ).rows;
    const me = await loggedIn(app, u?.username ?? '');
    const own = (await me.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    await me.post(`/api/question-sets/${own}/publish`);
    const r = await room(me, own);
    const h = await open({ kind: 'host', roomId: r.id }, me.cookieHeader());
    const gone = next<unknown>(h.socket, 'disconnect');
    await t.db.pool.query('UPDATE bidrix.users SET must_change_password = true WHERE id = $1', [id]);
    await svc().realtime.revalidateHosts();
    await gone;
    await expect(open({ kind: 'host', roomId: r.id }, me.cookieHeader())).rejects.toBeTruthy();
  });
});

describe('several tabs of one player', () => {
  test('tabs connecting at the same instant end with exactly one live connection', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const rooms = svc().rooms;
    const original = rooms.participant.bind(rooms);
    for (let round = 0; round < 3; round++) {
      // Alle Handshakes werden gleichzeitig fertig – so verbinden die Tabs im selben Moment.
      let release: () => void = () => undefined;
      const gate = new Promise<void>((res) => (release = res));
      let waiting = 0;
      const spy = vi.spyOn(rooms, 'participant').mockImplementation(async (roomId, token) => {
        const p = await original(roomId, token);
        if (++waiting === 3) release();
        await gate;
        return p;
      });
      const tabs = Array.from({ length: 3 }, () => {
        const s = connect(url, {
          path: '/socket.io',
          transports: ['websocket'],
          reconnection: false,
          auth: { kind: 'player', roomId: r.id },
          extraHeaders: { origin: ORIGIN, cookie: anna.browser.cookieHeader() },
        });
        sockets.push(s);
        return s;
      });
      await Promise.all(tabs.map((s) => next(s, 'connect')));
      spy.mockRestore();
      await new Promise((res) => setTimeout(res, 300));
      expect(
        tabs.filter((s) => s.connected),
        `round ${String(round)}`,
      ).toHaveLength(1);
      const server = (await svc().realtime.io.fetchSockets()).filter(
        (s) => s.data.conn.kind === 'player' && s.data.conn.participantId === anna.id,
      );
      expect(server, `round ${String(round)}`).toHaveLength(1);
      for (const s of tabs) s.disconnect();
      await new Promise((res) => setTimeout(res, 50));
    }
  });
});

describe('ordering of states', () => {
  test('the initial state never arrives after a newer broadcast', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const games = svc().games;
    const original = games.active.bind(games);
    vi.spyOn(games, 'active').mockImplementationOnce(async (roomId, db) => {
      const g = await original(roomId, db);
      // Während der Erstzustand unterwegs ist, ändert die Regie den Stand.
      void games.execute({
        roomId: r.id,
        actor: { role: 'host' },
        actorRef: null,
        actionId: randomUUID(),
        command: {
          type: 'player.rename',
          playerId: anna.id,
          name: 'Anna B',
          expectedVersion: g?.state.version,
        },
      });
      await new Promise((res) => setTimeout(res, 200));
      return g;
    });
    const versions: number[] = [];
    const s = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth: { kind: 'player', roomId: r.id },
      extraHeaders: { origin: ORIGIN, cookie: anna.browser.cookieHeader() },
    });
    sockets.push(s);
    s.on('game:state', (m: StateMsg<PlayerView>) => versions.push(m.view.version));
    await new Promise((res) => setTimeout(res, 800));
    expect(versions).toHaveLength(2);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
  });
});

describe('host commands re-check session, account and room on every command', () => {
  async function controlled() {
    const name = `checked${String(ipn++)}`;
    const id = await createUser(t, name, 'moderator');
    const me = await loggedIn(app, name);
    const own = (await me.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    await me.post(`/api/question-sets/${own}/publish`);
    const r = await room(me, own);
    const h = await open({ kind: 'host', roomId: r.id }, me.cookieHeader());
    return { id, r, h };
  }
  const ready = (h: { first: unknown }) => ({ type: 'game.pause', expectedVersion: version(h.first) });
  /** Abgelehnte Regie-Sockets werden getrennt; die Bestätigung kommt dann nicht mehr an. */
  async function refused(h: { socket: Socket; first: unknown }): Promise<void> {
    const gone = next<unknown>(h.socket, 'disconnect');
    await expect(command(h.socket, ready(h))).rejects.toThrow(/disconnected/u);
    await gone;
  }

  test('a session deleted outside this process is refused', async () => {
    const { id, h } = await controlled();
    await t.db.pool.query('DELETE FROM bidrix.sessions WHERE user_id = $1', [id]);
    await refused(h);
  });

  test('an account disabled directly in the database is refused', async () => {
    const { id, h } = await controlled();
    await t.db.pool.query('UPDATE bidrix.users SET disabled = true WHERE id = $1', [id]);
    await refused(h);
  });

  test('a room that belongs to someone else or is closed is refused', async () => {
    const a = await controlled();
    const other = await createUser(t, `other${String(ipn++)}`, 'moderator');
    await t.db.pool.query('UPDATE bidrix.rooms SET host_user_id = $1 WHERE id = $2', [other, a.r.id]);
    await refused(a.h);
    const b = await controlled();
    await t.db.pool.query("UPDATE bidrix.rooms SET status = 'closed' WHERE id = $1", [b.r.id]);
    await refused(b.h);
  });

  test('a valid host passes the check', async () => {
    const { h } = await controlled();
    const ack = await command(h.socket, ready(h));
    expect(ack.error).not.toBe('FORBIDDEN');
  });
});

describe('kicking players', () => {
  test('a kicked player is disconnected, cannot reconnect and stays out after a restart', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const gone = next<unknown>(p.socket, 'disconnect');
    expect(
      await command(h.socket, { type: 'player.remove', playerId: ben.id, expectedVersion: version(h.first) }),
    ).toMatchObject({
      ok: true,
    });
    await gone;
    await expect(open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader())).rejects.toBeTruthy();
    await host.post(`/api/rooms/${r.id}/restart`, {});
    const detail = (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>();
    expect(detail.game.players.map((x) => x.id)).toEqual([anna.id]);
  });
});

describe('restart and start', () => {
  test('restarting the game broadcasts the new lobby to every client', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    await command(h.socket, { type: 'game.start', expectedVersion: version(h.first) });
    await new Promise((res) => setTimeout(res, 100));
    const hostNext = next<StateMsg<HostView>>(h.socket, 'game:state');
    const playerNext = next<StateMsg<PlayerView>>(p.socket, 'game:state');
    expect((await host.post(`/api/rooms/${r.id}/restart`, {})).statusCode).toBeLessThan(300);
    expect((await hostNext).view.phase).toBe('lobby');
    expect((await playerNext).view.phase).toBe('lobby');
  });

  test('starting from the control socket plays the newest published version', async () => {
    const own = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
    await host.post(`/api/question-sets/${own}/publish`);
    const r = await room(host, own);
    await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const file = sampleFile();
    const changed = file.questions.map((q, i) => (i === 0 ? { ...q, prompt: 'Korrigierte Frage' } : q));
    expect(
      (await host.request('PUT', `/api/question-sets/${own}/questions`, { questions: changed })).statusCode,
    ).toBe(200);
    await host.post(`/api/question-sets/${own}/publish`);
    const ack = await command(h.socket, { type: 'game.start', expectedVersion: version(h.first) });
    expect(ack).toEqual({ ok: true, version: expect.any(Number) as number });
    const detail = (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>();
    expect(detail.game.questions.map((q) => q.prompt)).toContain('Korrigierte Frage');
    expect(await command(h.socket, { type: 'game.start', expectedVersion: 0 })).toMatchObject({ ok: false });
  });
});

describe('spectator and display links', () => {
  test('rotating a link invalidates it and disconnects its sockets', async () => {
    const r = await room();
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const gone = next<unknown>(d.socket, 'disconnect');
    const res = await host.post(`/api/rooms/${r.id}/links/rotate`, { kind: 'display' });
    expect(res.statusCode).toBe(200);
    const fresh = res.json<{ token: string }>().token;
    expect(fresh).not.toBe(r.displayToken);
    await gone;
    await expect(open({ kind: 'display', token: r.displayToken }, null)).rejects.toBeTruthy();
    await open({ kind: 'display', token: fresh }, null);
  });

  test('disabling spectators disconnects spectators but keeps the display', async () => {
    const r = await room();
    const s = await open({ kind: 'spectator', token: r.spectatorToken }, null);
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const gone = next<unknown>(s.socket, 'disconnect');
    let displayLost = false;
    d.socket.on('disconnect', () => (displayLost = true));
    await host.request('PATCH', `/api/rooms/${r.id}`, { spectatorsEnabled: false });
    await gone;
    await new Promise((res) => setTimeout(res, 100));
    expect(displayLost).toBe(false);
  });
});
