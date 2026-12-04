import { randomUUID } from 'node:crypto';
import type { HostStateView, HostView, PlayersView, PublicView } from '@bidrix/game-engine';
import { SOCKET_LIMITS, type CatalogPayload } from '@bidrix/shared';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { Browser, createUser, loggedIn, ORIGIN, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { WAIT_MS } from './helpers/timing.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let url: string;
let host: Browser;
let setId: string;
const sockets: Socket[] = [];

type StateMsg<V> = {
  view: V;
  serverNow: number;
  events: { type: string; audience: string }[];
  playerId?: string;
};

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  url = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;
  await createUser(t, 'host', 'moderator');
  host = await loggedIn(app, 'host');
  setId = (await host.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
  await host.post(`/api/question-sets/${setId}/publish`);
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

interface Room {
  id: string;
  code: string;
  spectatorToken: string;
  displayToken: string;
}

async function room(config: Record<string, unknown> = {}): Promise<Room> {
  const r = await host.post('/api/rooms', {
    name: 'Live',
    questionSetId: setId,
    config,
    spectatorsEnabled: true,
  });
  return r.json<{ room: Room }>().room;
}

let ipn = 0;
async function join(r: Room, name: string): Promise<{ browser: Browser; id: string }> {
  ipn++;
  const b = new Browser(app, `10.60.0.${String(ipn)}`);
  const res = await b.post(`/api/join/${r.code}`, { name, avatarSeed: name });
  return { browser: b, id: res.json<{ participantId: string }>().participantId };
}

function open(
  auth: Record<string, unknown>,
  cookie: string | null,
  origin = ORIGIN,
): Promise<{ socket: Socket; first: StateMsg<unknown>; catalogs: CatalogPayload[] }> {
  return new Promise((resolve, reject) => {
    const catalogs: CatalogPayload[] = [];
    const socket = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth,
      extraHeaders: { origin, ...(cookie ? { cookie } : {}) },
    });
    sockets.push(socket);
    socket.on('game:catalog', (c: CatalogPayload) => {
      catalogs.push(c);
    });
    socket.once('game:state', (first: StateMsg<unknown>) => {
      resolve({ socket, first, catalogs });
    });
    socket.once('connect_error', (e) => {
      reject(e);
    });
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

function send<T = { ok: boolean; error?: string; version?: number }>(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<T> {
  return payload === undefined
    ? socket.timeout(WAIT_MS).emitWithAck(event)
    : socket.timeout(WAIT_MS).emitWithAck(event, payload);
}

function command(socket: Socket, cmd: Record<string, unknown>) {
  return send(socket, 'game:command', { actionId: randomUUID(), command: cmd });
}

describe('connections and projections', () => {
  test('each role gets its own projection', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const spec = await open({ kind: 'spectator', token: r.spectatorToken }, null);
    const disp = await open({ kind: 'display', token: r.displayToken }, null);
    const hv = h.first.view as HostStateView;
    expect('questions' in hv).toBe(false);
    expect(h.catalogs).toHaveLength(1);
    expect(h.catalogs[0]?.key).toBe(hv.catalogKey);
    expect(h.catalogs[0]?.gameId).toBe(hv.id);
    expect(h.catalogs[0]?.questions[0]?.answers.length).toBeGreaterThan(0);
    expect(h.first.events).toEqual([]);
    const pv = p.first.view as PlayersView;
    expect(p.first.playerId).toBe(anna.id);
    expect(pv.notesEditable).toEqual({ private: false, team: false });
    expect(JSON.stringify(pv)).not.toContain('Gelb');
    expect((spec.first.view as PublicView).players).toHaveLength(2);
    expect(JSON.stringify(disp.first.view)).not.toContain('aliases');
    expect(typeof h.first.serverNow).toBe('number');
  });

  test('a wrong origin is refused', async () => {
    const r = await room();
    await expect(
      open({ kind: 'display', token: r.displayToken }, null, 'https://evil.example'),
    ).rejects.toBeTruthy();
  });

  test('invalid credentials are refused', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await expect(open({ kind: 'host', roomId: r.id }, anna.browser.cookieHeader())).rejects.toBeTruthy();
    await expect(open({ kind: 'player', roomId: r.id }, null)).rejects.toBeTruthy();
    await expect(open({ kind: 'spectator', token: 'x'.repeat(32) }, null)).rejects.toBeTruthy();
  });

  test('time sync returns the server clock', async () => {
    const r = await room();
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const ack = await send<{ serverNow: number }>(d.socket, 'time:sync');
    expect(Math.abs(ack.serverNow - Date.now())).toBeLessThan(5000);
  });
});

describe('host question catalog', () => {
  test('is sent once before the first state and again only when the questions change', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const states: StateMsg<HostStateView>[] = [];
    h.socket.on('game:state', (m: StateMsg<HostStateView>) => states.push(m));
    let v = (h.first.view as HostStateView).version;
    const run = async (cmd: Record<string, unknown>) => {
      const a = await command(h.socket, { ...cmd, expectedVersion: v });
      expect(a, JSON.stringify(cmd)).toMatchObject({ ok: true });
      v = a.version ?? v;
    };
    // Ohne Mischen bleibt der Katalog beim Start derselbe.
    await run({ type: 'game.start' });
    await run({ type: 'round.intro' });
    await run({ type: 'thinking.start' });
    await new Promise((res) => setTimeout(res, 100));
    expect(h.catalogs).toHaveLength(1);
    expect(states.length).toBeGreaterThanOrEqual(3);
    for (const st of states) {
      expect('questions' in st.view).toBe(false);
      expect(st.view.catalogKey).toBe(h.catalogs[0]?.key);
    }
    // Regie bekommt alle Ereignisse eines Commits in derselben Nachricht.
    expect(states.flatMap((st) => st.events.map((e) => e.type))).toContain('round.intro');
    expect(p.catalogs).toEqual([]);
    expect(d.catalogs).toEqual([]);
  });

  test('a shuffled start sends the new catalog before the state that uses it', async () => {
    const r = await room({ shuffleQuestions: true });
    await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const order: string[] = [];
    h.socket.on('game:catalog', (c: CatalogPayload) => order.push(`catalog:${c.key}`));
    h.socket.on('game:state', (m: StateMsg<HostStateView>) => order.push(`state:${m.view.catalogKey}`));
    const v = (h.first.view as HostStateView).version;
    expect(await command(h.socket, { type: 'game.start', expectedVersion: v })).toMatchObject({ ok: true });
    await new Promise((res) => setTimeout(res, 100));
    const before = h.catalogs[0]?.key;
    const last = h.catalogs.at(-1);
    expect(order.at(-1)).toBe(`state:${String(last?.key)}`);
    if (last?.key !== before) expect(order.at(-2)).toBe(`catalog:${String(last?.key)}`);
  });
});

describe('player broadcasts', () => {
  test('players on the same side (here: none yet) get one identical view; only the first state after connecting names the player', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    expect(pa.first.playerId).toBe(anna.id);
    expect(pb.first.playerId).toBe(ben.id);
    const aNext = next<StateMsg<PlayersView>>(pa.socket, 'game:state');
    const bNext = next<StateMsg<PlayersView>>(pb.socket, 'game:state');
    const v = (h.first.view as HostStateView).version;
    expect(await command(h.socket, { type: 'game.start', expectedVersion: v })).toMatchObject({ ok: true });
    const [a, b] = await Promise.all([aNext, bNext]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.playerId).toBeUndefined();
    expect('me' in a.view).toBe(false);
  });
});

describe('per-side player views', () => {
  test('a pending proof reaches only the proving side; the other team and unassigned players never see its text', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const [team1, team2] = (h.first.view as HostStateView).sides.map((x) => x.id);
    for (const [p, teamId] of [
      [anna, team1],
      [ben, team2],
    ] as const) {
      expect((await host.patch(`/api/rooms/${r.id}/participants/${p.id}`, { teamId })).statusCode).toBe(200);
    }
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    let v = (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game.version;
    for (const cmd of [
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      { type: 'bid.award', sideId: team1, amount: 2 },
    ]) {
      const a = await command(h.socket, { ...cmd, expectedVersion: v });
      expect(a, cmd.type).toMatchObject({ ok: true });
      v = a.version ?? v;
    }
    // Spätzugang im laufenden Spiel: ohne Team.
    const cem = await join(r, 'Cem');
    const pc = await open({ kind: 'player', roomId: r.id }, cem.browser.cookieHeader());
    expect((pc.first.view as PlayersView).pendingProofsBySide).toEqual({});

    const SECRET = 'Geheimbegriff';
    const record = (socket: Socket) => {
      const payloads: string[] = [];
      const views: PlayersView[] = [];
      socket.onAny((event: string, payload: unknown) => {
        payloads.push(`${event}:${JSON.stringify(payload)}`);
        if (event === 'game:state') views.push((payload as StateMsg<PlayersView>).view);
      });
      return { payloads, views };
    };
    const seenByAnna = record(pa.socket);
    const seenByBen = record(pb.socket);
    const seenByCem = record(pc.socket);
    const annaSees = new Promise<PlayersView>((resolve) => {
      pa.socket.on('game:state', (m: StateMsg<PlayersView>) => {
        if (m.view.pendingProofsBySide[team1 ?? '']?.some((x) => x.text === SECRET)) resolve(m.view);
      });
    });
    expect(await command(pa.socket, { type: 'proof.submit', text: SECRET })).toMatchObject({ ok: true });
    const own = await annaSees;
    expect(Object.keys(own.pendingProofsBySide)).toEqual([team1]);
    expect(own.pendingProofsBySide[team1 ?? '']?.map(({ text, playerId }) => ({ text, playerId }))).toEqual([
      { text: SECRET, playerId: anna.id },
    ]);
    await new Promise((res) => setTimeout(res, 200));
    for (const seen of [seenByBen, seenByCem]) {
      expect(seen.views.length).toBeGreaterThan(0);
      for (const view of seen.views) expect(view.pendingProofsBySide).toEqual({});
      expect(seen.payloads.join(' | ')).not.toContain(SECRET);
    }
    expect(seenByAnna.views.length).toBeGreaterThan(0);
  });
});

describe('commands', () => {
  test('host commands broadcast new state to every role', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const version = (h.first.view as HostView).version;
    const pNext = next<StateMsg<PlayersView>>(p.socket, 'game:state');
    const dNext = next<StateMsg<PublicView>>(d.socket, 'game:state');
    const ack = await command(h.socket, { type: 'game.start', expectedVersion: version });
    expect(ack).toEqual({ ok: true, version: version + 1 });
    expect((await pNext).view.phase).toBe('round_prep');
    expect((await dNext).view.phase).toBe('round_prep');
  });

  test('players cannot send host commands', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    expect(
      await command(p.socket, { type: 'bid.award', sideId: randomUUID(), amount: 1, expectedVersion: 0 }),
    ).toMatchObject({
      ok: false,
      error: 'FORBIDDEN',
    });
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    expect(await command(d.socket, { type: 'player.ready', ready: true })).toMatchObject({
      ok: false,
      error: 'FORBIDDEN',
    });
  });

  test('team and guest management is HTTP-only, also for the host', async () => {
    const r = await room();
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const v = (h.first.view as HostStateView).version;
    for (const cmd of [
      { type: 'team.create', team: { id: randomUUID(), name: 'X', color: 'lime' } },
      { type: 'team.update', teamId: randomUUID(), name: 'Y' },
      { type: 'team.remove', teamId: randomUUID() },
      { type: 'player.add', player: { id: randomUUID(), name: 'G', avatarSeed: 'g', hostManaged: true } },
    ]) {
      expect(await command(h.socket, { ...cmd, expectedVersion: v }), cmd.type).toEqual({
        ok: false,
        error: 'FORBIDDEN',
      });
    }
  });

  test("a player cannot act for someone else's id", async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const p = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const ack = await command(p.socket, { type: 'player.ready', ready: true, playerId: anna.id });
    expect(ack.ok).toBe(false);
    const ok = await command(p.socket, { type: 'player.ready', ready: true });
    expect(ok.ok).toBe(true);
    const detail = (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>();
    expect(detail.game.players.find((x) => x.id === anna.id)?.ready).toBe(false);
    expect(detail.game.players.find((x) => x.id === ben.id)?.ready).toBe(true);
  });

  test('malformed payloads and missing acks are handled', async () => {
    const r = await room();
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    expect(
      await send(h.socket, 'game:command', { actionId: 'nope', command: { type: 'game.start' } }),
    ).toMatchObject({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });
    h.socket.emit('game:command', {
      actionId: randomUUID(),
      command: { type: 'game.start', expectedVersion: 0 },
    });
    expect(await send<{ serverNow: number }>(h.socket, 'time:sync')).toHaveProperty('serverNow');
  });

  test('commands are rate limited per socket', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const acks = await Promise.all(
      Array.from({ length: 25 }, (_, i) => command(p.socket, { type: 'player.ready', ready: i % 2 === 0 })),
    );
    expect(acks.filter((a) => a.error === 'RATE_LIMITED').length).toBeGreaterThan(0);
  });

  test('the host socket has its own larger command budget', async () => {
    const r = await room();
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const burst = (n: number) =>
      Promise.all(Array.from({ length: n }, () => command(h.socket, { type: 'round.intro' })));
    // Weit über dem Spielerbudget (20/5 s): nichts wird gedrosselt.
    const first = await burst(SOCKET_LIMITS.commandsPer5s * 3);
    expect(first.filter((a) => a.error === 'RATE_LIMITED')).toHaveLength(0);
    // Über dem Regiebudget greift die Drossel.
    const rest = await burst(SOCKET_LIMITS.hostCommandsPer5s);
    expect(rest.filter((a) => a.error === 'RATE_LIMITED').length).toBeGreaterThan(0);
  });
});

describe('isolation, presence and reconnects', () => {
  test('events of room A never reach room B', async () => {
    const a = await room();
    const b = await room();
    const ha = await open({ kind: 'host', roomId: a.id }, host.cookieHeader());
    const db = await open({ kind: 'display', token: b.displayToken }, null);
    let leaked = false;
    db.socket.on('game:state', () => {
      leaked = true;
    });
    const changed = next<unknown>(ha.socket, 'game:state');
    await join(a, 'Zed');
    await changed;
    await new Promise((res) => setTimeout(res, 200));
    expect(leaked).toBe(false);
  });

  test('a second tab takes over', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const first = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const replaced = next<unknown>(first.socket, 'session:replaced');
    const disconnected = next<unknown>(first.socket, 'disconnect');
    await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    await replaced;
    await disconnected;
  });

  test('reconnecting delivers current state and own notes; presence is broadcast', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    let v = (h.first.view as HostView).version;
    for (const type of ['game.start', 'round.intro']) {
      v = ((await command(h.socket, { type, expectedVersion: v })) as { version: number }).version;
    }
    const presence = next<{ connected: string[]; hostConnected: boolean }>(h.socket, 'room:presence');
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    expect(await presence).toEqual({ connected: [anna.id], hostConnected: true });
    const item = { id: randomUUID(), text: 'Rot', used: false };
    expect(await send(p.socket, 'notes:update', { items: [item] })).toEqual({ ok: true });
    p.socket.disconnect();
    const notesOnConnect = new Promise<{ items: unknown[] }>((resolve) => {
      const s = connect(url, {
        path: '/socket.io',
        transports: ['websocket'],
        reconnection: false,
        auth: { kind: 'player', roomId: r.id },
        extraHeaders: { origin: ORIGIN, cookie: anna.browser.cookieHeader() },
      });
      sockets.push(s);
      s.once('notes:state', resolve);
    });
    expect((await notesOnConnect).items).toEqual([item]);
  });

  test('notes of one player never reach another', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    let v = (h.first.view as HostView).version;
    for (const type of ['game.start', 'round.intro']) {
      v = ((await command(h.socket, { type, expectedVersion: v })) as { version: number }).version;
    }
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const seen: string[] = [];
    for (const s of [h.socket, pb.socket])
      s.onAny((ev: string, payload: unknown) => seen.push(`${ev}:${JSON.stringify(payload)}`));
    await send(pa.socket, 'notes:update', {
      items: [{ id: randomUUID(), text: 'GeheimeNotiz', used: false }],
    });
    await new Promise((res) => setTimeout(res, 150));
    expect(seen.join('\n')).not.toContain('GeheimeNotiz');
  });

  test('closing a room notifies and disconnects everyone', async () => {
    const r = await room();
    const d = await open({ kind: 'display', token: r.displayToken }, null);
    const closed = next<unknown>(d.socket, 'room:closed');
    await host.post(`/api/rooms/${r.id}/close`);
    await closed;
  });
});

type TeamNotesMsg = { teamId: string; version: number; items: { id: string; text: string; used: boolean }[] };
type Ack = { ok: boolean; error?: string; version?: number; state?: TeamNotesMsg };

/** Zeichnet alle Nachrichten eines Sockets als Text auf. */
function recordAll(socket: Socket): string[] {
  const seen: string[] = [];
  socket.onAny((event: string, payload: unknown) => seen.push(`${event}:${JSON.stringify(payload)}`));
  return seen;
}

function teamOp(socket: Socket, op: Record<string, unknown>, teamId?: string): Promise<Ack> {
  return send<Ack>(socket, 'team-notes:op', { ...(teamId ? { teamId } : {}), op });
}

const addOp = (text: string) => ({ kind: 'add', id: randomUUID(), text });

/** Wartet auf die erste Nachricht `event`, die `pred` erfüllt. */
function until<T>(socket: Socket, event: string, pred: (m: T) => boolean, timeout = WAIT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, on);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeout);
    function on(m: T) {
      if (!pred(m)) return;
      clearTimeout(timer);
      socket.off(event, on);
      resolve(m);
    }
    socket.on(event, on);
  });
}

/**
 * Teamraum: Anna und Alex in Team 1, Ben in Team 2 (Zuordnung über die HTTP-Route), alle verbunden; die Regie
 * steuert über ihren Socket.
 */
async function teamTable(config: Record<string, unknown> = {}) {
  const r = await room(config);
  const anna = await join(r, 'Anna');
  const alex = await join(r, 'Alex');
  const ben = await join(r, 'Ben');
  const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
  const [team1 = '', team2 = ''] = (h.first.view as HostStateView).sides.map((x) => x.id);
  for (const [p, teamId] of [
    [anna, team1],
    [alex, team1],
    [ben, team2],
  ] as const) {
    expect((await host.patch(`/api/rooms/${r.id}/participants/${p.id}`, { teamId })).statusCode).toBe(200);
  }
  const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
  const px = await open({ kind: 'player', roomId: r.id }, alex.browser.cookieHeader());
  const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
  const current = async () => (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game;
  const run = async (cmd: Record<string, unknown>) => {
    const a = await command(h.socket, { ...cmd, expectedVersion: (await current()).version });
    expect(a, JSON.stringify(cmd)).toMatchObject({ ok: true });
  };
  return { r, anna, alex, ben, h, pa, px, pb, team1, team2, current, run };
}

describe('team rooms and team notes', () => {
  test('a player of team 2 never receives team 1 notes or pending proofs; writing to team 1 is FORBIDDEN', async () => {
    const tt = await teamTable();
    const { pa, px, pb, team1, team2 } = tt;
    for (const type of ['game.start', 'round.intro', 'thinking.start']) await tt.run({ type });
    const benSees = recordAll(pb.socket);
    const hostSees = recordAll(tt.h.socket);
    const spec = await open({ kind: 'spectator', token: tt.r.spectatorToken }, null);
    const specSees = recordAll(spec.socket);

    const NOTE = 'Teamgeheimnis-A';
    const item = addOp(NOTE);
    const alexGets = until<TeamNotesMsg>(px.socket, 'team-notes:state', (m) =>
      m.items.some((i) => i.text === NOTE),
    );
    const own = await teamOp(pa.socket, item, team1);
    expect(own).toMatchObject({ ok: true, state: { teamId: team1, version: 1 } });
    expect((await alexGets).teamId).toBe(team1);

    // Fremde Liste: weder mit noch ohne ausdrückliche Team-ID erreichbar.
    expect(await teamOp(pb.socket, addOp('Einbruch'), team1)).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await teamOp(pb.socket, { kind: 'remove', id: item.id }, team1)).toEqual({
      ok: false,
      error: 'FORBIDDEN',
    });
    // Ohne Team-ID gilt immer das eigene Team.
    expect(await teamOp(pb.socket, addOp('Eigenes B'))).toMatchObject({ ok: true, state: { teamId: team2 } });
    // Regie und Zuschauer haben keine Teamliste.
    expect(await teamOp(tt.h.socket, addOp('Regie'), team1)).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await teamOp(spec.socket, addOp('Zuschauer'), team1)).toEqual({ ok: false, error: 'FORBIDDEN' });
    // Ungültige Operationen (strict) werden abgelehnt.
    expect(await teamOp(pa.socket, { ...addOp('x'), extra: 1 }, team1)).toEqual({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });
    expect(await send(pa.socket, 'team-notes:op', { op: addOp('x'), teamId: team1, more: true })).toEqual({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });

    await tt.run({ type: 'thinking.end' });
    await tt.run({ type: 'bid.award', sideId: team1, amount: 2 });
    const PROOF = 'Beweis-aus-Liste';
    const annaSees = until<StateMsg<PlayersView>>(pa.socket, 'game:state', (m) =>
      (m.view.pendingProofsBySide[team1] ?? []).some((x) => x.text === PROOF),
    );
    expect(
      await command(pa.socket, { type: 'proof.submit', text: PROOF, noteItemId: item.id }),
    ).toMatchObject({
      ok: true,
    });
    await annaSees;
    await new Promise((res) => setTimeout(res, 150));
    // Offener Beweis von Team 1: Team 2 und Zuschauer sehen ihn nie.
    expect(benSees.join('\n')).not.toContain(PROOF);
    expect(specSees.join('\n')).not.toContain(PROOF);

    // Wertung als richtig hakt den Listeneintrag ab; das Team bekommt die Liste neu.
    const game = await tt.current();
    const attempt = game.round?.proving?.attempts.at(-1)?.id;
    const answer = game.questions[game.round?.questionIndex ?? 0]?.answers[0]?.id;
    const ticked = until<TeamNotesMsg>(px.socket, 'team-notes:state', (m) =>
      m.items.some((i) => i.id === item.id && i.used),
    );
    await tt.run({ type: 'proof.judge', attemptId: attempt, verdict: 'correct', answerId: answer });
    expect((await ticked).teamId).toBe(team1);
    await new Promise((res) => setTimeout(res, 150));
    for (const seen of [benSees, hostSees, specSees]) {
      expect(seen.join('\n')).not.toContain(NOTE);
      expect(seen.filter((m) => m.startsWith('team-notes:state')).join('\n')).not.toContain(team1);
    }
    expect(hostSees.some((m) => m.startsWith('team-notes:state'))).toBe(false);
  });

  test('moving a player A→B during thinking ends access to A, sends the B list and stops A updates', async () => {
    const tt = await teamTable();
    const { anna, pa, px, pb, team1, team2 } = tt;
    for (const type of ['game.start', 'round.intro', 'thinking.start']) await tt.run({ type });
    expect(await teamOp(pb.socket, addOp('Liste-B'))).toMatchObject({ ok: true });
    expect(await teamOp(px.socket, addOp('Liste-A'))).toMatchObject({ ok: true });

    const annaSees = recordAll(pa.socket);
    const bList = until<TeamNotesMsg>(pa.socket, 'team-notes:state', (m) => m.teamId === team2);
    const res = await host.patch(`/api/rooms/${tt.r.id}/participants/${anna.id}`, { teamId: team2 });
    expect(res.statusCode).toBe(200);
    expect((await bList).items.map((i) => i.text)).toEqual(['Liste-B']);

    // Nächste Operation auf die alte Liste scheitert; ohne Team-ID landet sie in der neuen.
    expect(await teamOp(pa.socket, addOp('Zu spät'), team1)).toEqual({ ok: false, error: 'FORBIDDEN' });
    const benGets = until<TeamNotesMsg>(pb.socket, 'team-notes:state', (m) =>
      m.items.some((i) => i.text === 'Von Anna'),
    );
    expect(await teamOp(pa.socket, addOp('Von Anna'))).toMatchObject({ ok: true, state: { teamId: team2 } });
    await benGets;

    // Änderungen der alten Liste erreichen Anna nicht mehr.
    expect(await teamOp(px.socket, addOp('A-Nach-Wechsel'))).toMatchObject({ ok: true });
    await new Promise((res) => setTimeout(res, 200));
    const after = annaSees.join('\n');
    expect(after).not.toContain('A-Nach-Wechsel');
    expect(after).not.toContain('Liste-A');
  });

  test('choosing a team in the lobby joins its room and sends its list', async () => {
    const r = await room({ teamSelection: 'players' });
    const anna = await join(r, 'Anna');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const [team1 = ''] = (h.first.view as HostStateView).sides.map((x) => x.id);
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const list = until<TeamNotesMsg>(pa.socket, 'team-notes:state', (m) => m.teamId === team1);
    expect(await command(pa.socket, { type: 'player.chooseTeam', teamId: team1 })).toMatchObject({
      ok: true,
    });
    expect((await list).items).toEqual([]);
  });

  test('a reconnecting team member gets the current state and its team list', async () => {
    const tt = await teamTable();
    for (const type of ['game.start', 'round.intro', 'thinking.start']) await tt.run({ type });
    expect(await teamOp(tt.px.socket, addOp('Schon da'))).toMatchObject({ ok: true });
    tt.pa.socket.disconnect();
    const s = connect(url, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      auth: { kind: 'player', roomId: tt.r.id },
      extraHeaders: { origin: ORIGIN, cookie: tt.anna.browser.cookieHeader() },
    });
    sockets.push(s);
    const list = await next<TeamNotesMsg>(s, 'team-notes:state');
    expect(list).toMatchObject({ teamId: tt.team1, items: [{ text: 'Schon da' }] });
  });

  test('two members bidding with the same expectedVersion at once: exactly one succeeds', async () => {
    const tt = await teamTable();
    for (const type of ['game.start', 'round.intro', 'thinking.start', 'thinking.end'])
      await tt.run({ type });
    let game = await tt.current();
    if (game.round?.bidding?.turnSideId === tt.team2) {
      expect(await command(tt.pb.socket, { type: 'bid.place', amount: 1 })).toMatchObject({ ok: true });
      game = await tt.current();
    }
    expect(game.round?.bidding?.turnSideId).toBe(tt.team1);
    const amount = (game.round?.bidding?.highBid ?? 0) + 1;
    const acks = await Promise.all(
      [tt.pa.socket, tt.px.socket].map((s) =>
        command(s, { type: 'bid.place', amount, expectedVersion: game.version }),
      ),
    );
    expect(acks.filter((a) => a.ok)).toHaveLength(1);
    expect(['STALE_VERSION', 'NOT_YOUR_TURN']).toContain(acks.find((a) => !a.ok)?.error);
    const after = await tt.current();
    expect(after.round?.bidding?.history.filter((b) => b.sideId === tt.team1)).toHaveLength(1);
  });

  test('players may not name a side or player; host commands stay FORBIDDEN', async () => {
    const tt = await teamTable();
    for (const type of ['game.start', 'round.intro', 'thinking.start', 'thinking.end'])
      await tt.run({ type });
    for (const cmd of [
      { type: 'bid.place', amount: 1, sideId: tt.team1 },
      { type: 'bid.pass', sideId: tt.team1 },
      { type: 'player.ready', ready: true, playerId: tt.anna.id },
    ]) {
      expect(await command(tt.pa.socket, cmd), cmd.type).toEqual({ ok: false, error: 'INVALID_PAYLOAD' });
    }
    expect(await command(tt.pa.socket, { type: 'bid.award', sideId: tt.team1, amount: 1 })).toEqual({
      ok: false,
      error: 'FORBIDDEN',
    });
  });

  test('spectators and displays can send nothing', async () => {
    const r = await room();
    await join(r, 'Anna');
    for (const auth of [
      { kind: 'spectator', token: r.spectatorToken },
      { kind: 'display', token: r.displayToken },
    ]) {
      const s = await open(auth, null);
      expect(await command(s.socket, { type: 'player.ready', ready: true }), auth.kind).toMatchObject({
        ok: false,
        error: 'FORBIDDEN',
      });
      expect(await send(s.socket, 'notes:update', { items: [] }), auth.kind).toMatchObject({
        ok: false,
        error: 'FORBIDDEN',
      });
      expect(await teamOp(s.socket, addOp('x')), auth.kind).toEqual({ ok: false, error: 'FORBIDDEN' });
    }
  });

  test('solo mode: no team rooms, each player gets its own view, team lists are FORBIDDEN', async () => {
    const r = await room({ teamMode: 'solo' });
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const benSees = recordAll(pb.socket);
    let v = (h.first.view as HostStateView).version;
    for (const cmd of [
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      { type: 'bid.award', sideId: anna.id, amount: 2 },
    ]) {
      const a = await command(h.socket, { ...cmd, expectedVersion: v });
      expect(a, cmd.type).toMatchObject({ ok: true });
      v = a.version ?? v;
    }
    const SECRET = 'Solo-Beweis';
    const annaSees = until<StateMsg<PlayersView>>(pa.socket, 'game:state', (m) =>
      (m.view.pendingProofsBySide[anna.id] ?? []).some((x) => x.text === SECRET),
    );
    expect(await command(pa.socket, { type: 'proof.submit', text: SECRET })).toMatchObject({ ok: true });
    await annaSees;
    await new Promise((res) => setTimeout(res, 150));
    expect(benSees.some((m) => m.startsWith('game:state'))).toBe(true);
    expect(benSees.join('\n')).not.toContain(SECRET);
    expect(await teamOp(pa.socket, addOp('x'))).toEqual({ ok: false, error: 'FORBIDDEN' });
  });

  test('renaming a player over the control socket updates the participant row; a taken name is refused', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, host.cookieHeader());
    let v = (h.first.view as HostStateView).version;
    const renamed = await command(h.socket, {
      type: 'player.rename',
      playerId: anna.id,
      name: 'Anna Neu',
      expectedVersion: v,
    });
    expect(renamed).toMatchObject({ ok: true });
    v = renamed.version ?? v;
    const row = await t.db.pool.query<{ display_name: string }>(
      'SELECT display_name FROM bidrix.room_participants WHERE id = $1',
      [anna.id],
    );
    expect(row.rows[0]?.display_name).toBe('Anna Neu');
    expect(
      await command(h.socket, { type: 'player.rename', playerId: anna.id, name: 'ben', expectedVersion: v }),
    ).toMatchObject({ ok: false, error: 'NAME_TAKEN' });
    const game = (await host.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game;
    expect(game.version).toBe(v);
    expect(game.players.find((p) => p.id === anna.id)?.name).toBe('Anna Neu');
  });
});
