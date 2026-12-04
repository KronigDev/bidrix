import { randomUUID } from 'node:crypto';
import type { HostView, PublicView } from '@bidrix/game-engine';
import type { CatalogPayload } from '@bidrix/shared';
import type { FastifyInstance } from 'fastify';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { Browser, createUser, errorCode, loggedIn, ORIGIN, testApp } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { WAIT_MS } from './helpers/timing.ts';
import { sampleFile } from './helpers/fixtures.ts';

let t: TestDatabase;
let app: FastifyInstance;
let url: string;
let hostA: Browser;
let hostB: Browser;
let setId: string;
const sockets: Socket[] = [];

interface Room {
  id: string;
  code: string;
  spectatorToken: string;
  displayToken: string;
}
type Ack = { ok: boolean; error?: string; version?: number };

beforeAll(async () => {
  t = await createTestDatabase();
  app = await testApp(t);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  url = `http://127.0.0.1:${String(typeof addr === 'object' && addr ? addr.port : 0)}`;
  await createUser(t, 'hosta', 'moderator');
  await createUser(t, 'hostb', 'moderator');
  hostA = await loggedIn(app, 'hosta');
  hostB = await loggedIn(app, 'hostb');
  setId = (await hostA.post('/api/question-sets/import/json', sampleFile())).json<{ id: string }>().id;
  await hostA.post(`/api/question-sets/${setId}/publish`);
});
afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

async function room(extra: Record<string, unknown> = {}): Promise<Room> {
  const r = await hostA.post('/api/rooms', {
    name: 'Sicher',
    questionSetId: setId,
    config: {},
    spectatorsEnabled: true,
    ...extra,
  });
  return r.json<{ room: Room }>().room;
}

let ipn = 0;
async function join(r: Room, name: string): Promise<{ browser: Browser; id: string }> {
  ipn++;
  const b = new Browser(app, `10.70.0.${String(ipn)}`);
  const res = await b.post(`/api/join/${r.code}`, { name, avatarSeed: name });
  return { browser: b, id: res.json<{ participantId: string }>().participantId };
}

function open(
  auth: Record<string, unknown>,
  cookie: string | null,
  origin = ORIGIN,
): Promise<{ socket: Socket; first: unknown; catalogs: CatalogPayload[] }> {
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
    socket.once('game:state', (first: unknown) => {
      resolve({ socket, first, catalogs });
    });
    socket.once('connect_error', reject);
  });
}

function command(socket: Socket, cmd: Record<string, unknown>): Promise<Ack> {
  return socket.timeout(WAIT_MS).emitWithAck('game:command', { actionId: randomUUID(), command: cmd });
}

/** Zeichnet alle Nachrichten eines Sockets auf und prüft jede gegen die zu diesem Zeitpunkt verdeckten Lösungen. */
function leakRecorder(socket: Socket, secrets: { id: string; forms: string[] }[], label: string) {
  const revealed = new Set<string>();
  const leaks: string[] = [];
  let messages = 0;
  socket.onAny((event: string, payload: unknown) => {
    messages++;
    if (event === 'game:state') {
      const view = (payload as { view: PublicView }).view;
      for (const r of view.revealed) revealed.add(r.answerId);
    }
    const text = JSON.stringify(payload);
    for (const s of secrets) {
      if (revealed.has(s.id)) continue;
      if (text.includes(s.id)) leaks.push(`${label}/${event}: id ${s.id}`);
      for (const f of s.forms)
        if (text.includes(`"${f}"`) || text.includes(`"${f} `)) leaks.push(`${label}/${event}: ${f}`);
    }
  });
  return { leaks, count: () => messages };
}

describe('no solution leaks', () => {
  test('a full game over sockets never sends hidden answers to players, spectators or displays', async () => {
    const r = await room({ config: { rounds: 2 } });
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, hostA.cookieHeader());
    const hv = (h.first as { view: HostView }).view;
    const secrets = (h.catalogs[0]?.questions ?? []).flatMap((q) =>
      q.answers.map((a) => ({ id: a.id, forms: [a.text, ...a.aliases] })),
    );
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const sp = await open({ kind: 'spectator', token: r.spectatorToken }, null);
    const dp = await open({ kind: 'display', token: r.displayToken }, null);
    const recorders = [
      leakRecorder(pa.socket, secrets, 'anna'),
      leakRecorder(pb.socket, secrets, 'ben'),
      leakRecorder(sp.socket, secrets, 'spectator'),
      leakRecorder(dp.socket, secrets, 'display'),
    ];
    /** Teamlisten und offene Beweise: nur die eigene Seite; Zuschauer und Präsentation nie. */
    const foreign: string[] = [];
    const sideOf = new Map<Socket, string | undefined>([
      [pa.socket, hv.sides[0]?.id],
      [pb.socket, hv.sides[1]?.id],
      [sp.socket, undefined],
      [dp.socket, undefined],
    ]);
    const markers = new Map<string, string>();
    for (const [socket, own] of sideOf) {
      socket.onAny((event: string, payload: unknown) => {
        const text = JSON.stringify(payload);
        for (const [marker, side] of markers) if (side !== own && text.includes(marker)) foreign.push(marker);
        if (event === 'team-notes:state' && (payload as { teamId: string }).teamId !== own)
          foreign.push(`team-notes:${event}`);
        if (event === 'game:state') {
          const pending = (payload as { view: { pendingProofsBySide?: Record<string, unknown> } }).view
            .pendingProofsBySide;
          if (own === undefined && pending !== undefined) foreign.push('pending proofs to public');
          for (const key of Object.keys(pending ?? {}))
            if (key !== own) foreign.push(`pending proofs of ${key}`);
        }
      });
    }
    let v = hv.version;
    const host = async (cmd: Record<string, unknown>) => {
      const a = await command(h.socket, { ...cmd, expectedVersion: v });
      expect(a, JSON.stringify(cmd)).toMatchObject({ ok: true });
      v = a.version ?? v;
    };
    // Teams per Regie zuordnen: Anna → Team 1, Ben → Team 2.
    for (const [i, p] of [anna, ben].entries()) {
      const res = await hostA.patch(`/api/rooms/${r.id}/participants/${p.id}`, { teamId: hv.sides[i]?.id });
      expect(res.statusCode).toBe(200);
    }
    v = (await hostA.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game.version;
    const socketOf = new Map([
      [anna.id, pa.socket],
      [ben.id, pb.socket],
    ]);
    const current = async () => (await hostA.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game;
    /** Spieler-Socket eines Mitglieds der Seite. */
    const memberSocket = (game: HostView, sideId: string | null | undefined) => {
      const id = game.players.find((p) => p.sideId === sideId)?.id ?? '';
      const socket = socketOf.get(id);
      if (!socket) throw new Error(`no socket for side ${String(sideId)}`);
      return socket;
    };
    const player = async (socket: Socket, cmd: Record<string, unknown>) => {
      expect(await command(socket, cmd), JSON.stringify(cmd)).toMatchObject({ ok: true });
      v = (await current()).version;
    };
    await host({ type: 'game.start' });
    for (let round = 0; round < 2; round++) {
      await host({ type: 'round.intro' });
      await host({ type: 'thinking.start' });
      for (const [i, socket] of [pa.socket, pb.socket].entries()) {
        const marker = `Teamnotiz-${String(i)}-${String(round)}`;
        markers.set(marker, hv.sides[i]?.id ?? '');
        const ack: unknown = await socket
          .timeout(WAIT_MS)
          .emitWithAck('team-notes:op', { op: { kind: 'add', id: randomUUID(), text: marker } });
        expect(ack).toMatchObject({ ok: true });
      }
      await host({ type: 'thinking.end' });
      // Bieten über die Spieler-Sockets: die eröffnende Seite bietet 2, die andere passt.
      let game = await current();
      const opener = game.round?.bidding?.turnSideId;
      await player(memberSocket(game, opener), { type: 'bid.place', amount: 2 });
      game = await current();
      // Ein Gebot in Höhe der Lösungsanzahl beendet das Bieten sofort (zweite Frage: zwei Lösungen).
      if (game.phase === 'bidding')
        await player(memberSocket(game, game.round?.bidding?.turnSideId), { type: 'bid.pass' });
      game = await current();
      expect(game.phase).toBe('proving');
      const q = game.questions[game.round?.questionIndex ?? 0];
      const first = q?.answers[0];
      // Eigene Eingaben sieht die eigene Seite bis zur Wertung; Großschreibung hält sie vom Lösungstext getrennt.
      const prover = memberSocket(game, opener);
      await player(prover, { type: 'proof.submit', text: (first?.text ?? '').toUpperCase() });
      let attempt = (await current()).round?.proving?.attempts.at(-1)?.id;
      await host({ type: 'proof.judge', attemptId: attempt, verdict: 'correct', answerId: first?.id });
      await player(prover, { type: 'proof.submit', text: 'Falsch geraten' });
      attempt = (await current()).round?.proving?.attempts.at(-1)?.id;
      await host({ type: 'proof.judge', attemptId: attempt, verdict: 'wrong' });
      await host({ type: 'proof.end', result: 'failure' });
      await host({ type: 'standings.show' });
      await host({ type: 'round.next' });
    }
    // Beendet: kein aktives Spiel mehr am Raum.
    expect(await current()).toBeNull();
    await new Promise((res) => setTimeout(res, 200));
    expect(secrets.length).toBeGreaterThan(0);
    for (const rec of recorders) {
      expect(rec.count()).toBeGreaterThan(10);
      expect(rec.leaks).toEqual([]);
    }
    expect(markers.size).toBe(4);
    expect(foreign).toEqual([]);
    const httpBodies = [
      (await anna.browser.get(`/api/play/${r.id}/me`)).body,
      (await new Browser(app).get(`/api/join/${r.code}`)).body,
      (await new Browser(app).get(`/api/spectate/${r.spectatorToken}`)).body,
      (await new Browser(app).get(`/api/display/${r.displayToken}`)).body,
    ].join('\n');
    for (const s of secrets) {
      expect(httpBodies).not.toContain(s.id);
      for (const f of s.forms) expect(httpBodies).not.toContain(`"${f}"`);
    }
  });
});

describe('private notes', () => {
  test('no other connection ever receives a note text', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    const ben = await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, hostA.cookieHeader());
    let v = (h.first as { view: HostView }).view.version;
    for (const type of ['game.start', 'round.intro'])
      v = (await command(h.socket, { type, expectedVersion: v })).version ?? v;
    const pa = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const pb = await open({ kind: 'player', roomId: r.id }, ben.browser.cookieHeader());
    const dp = await open({ kind: 'display', token: r.displayToken }, null);
    const seen: string[] = [];
    for (const s of [h.socket, pb.socket, dp.socket])
      s.onAny((ev: string, p: unknown) => seen.push(`${ev}${JSON.stringify(p)}`));
    const marker = `Marker-${randomUUID()}`;
    expect(
      await pa.socket
        .timeout(WAIT_MS)
        .emitWithAck('notes:update', { items: [{ id: randomUUID(), text: marker, used: false }] }),
    ).toEqual({ ok: true });
    v = (await hostA.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game.version;
    await command(h.socket, { type: 'thinking.start', expectedVersion: v });
    await new Promise((res) => setTimeout(res, 200));
    expect(seen.join('\n')).not.toContain(marker);
    expect((await hostA.get(`/api/rooms/${r.id}`)).body).not.toContain(marker);
    const hostNotes: unknown = await h.socket.timeout(WAIT_MS).emitWithAck('notes:update', { items: [] });
    expect(hostNotes).toMatchObject({ ok: false, error: 'FORBIDDEN' });
  });
});

describe('cross-room access', () => {
  test('another moderator gets 404 on every host route and cannot open a host socket', async () => {
    const r = await room();
    const routes: [string, string, unknown?][] = [
      ['GET', `/api/rooms/${r.id}`],
      ['PATCH', `/api/rooms/${r.id}`, { name: 'x' }],
      ['POST', `/api/rooms/${r.id}/invitation/rotate`, {}],
      ['POST', `/api/rooms/${r.id}/lock`, { locked: true }],
      ['POST', `/api/rooms/${r.id}/close`, {}],
      ['POST', `/api/rooms/${r.id}/restart`, {}],
      ['GET', `/api/rooms/${r.id}/qr.svg`],
    ];
    for (const [method, path, body] of routes) {
      const res = await hostB.request(method, path, body);
      expect(res.statusCode, `${method} ${path}`).toBe(404);
    }
    await expect(open({ kind: 'host', roomId: r.id }, hostB.cookieHeader())).rejects.toBeTruthy();
  });

  test('a participant of room A cannot connect to room B', async () => {
    const a = await room();
    const b = await room();
    const anna = await join(a, 'Anna');
    const forged = anna.browser.cookieHeader().replace(`bx_p_${a.id}`, `bx_p_${b.id}`);
    await expect(open({ kind: 'player', roomId: b.id }, forged)).rejects.toBeTruthy();
  });

  test('cross-site websocket hijacking with a valid cookie is refused', async () => {
    const r = await room();
    await expect(
      open({ kind: 'host', roomId: r.id }, hostA.cookieHeader(), 'https://evil.example'),
    ).rejects.toBeTruthy();
  });
});

describe('payload manipulation', () => {
  test('players cannot send privileged commands', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    const privileged = [
      { type: 'score.adjust', sideId: anna.id, delta: 100, reason: 'x' },
      { type: 'bid.award', sideId: anna.id, amount: 1 },
      { type: 'proof.judge', attemptId: 'x', verdict: 'correct' },
      { type: 'team.assign', playerId: anna.id, teamId: null },
      { type: 'timer.adjust', deltaMs: 60_000 },
      { type: 'timer.expire' },
      { type: 'undo' },
      { type: 'game.end' },
      { type: 'game.start' },
    ];
    for (const cmd of privileged) {
      expect(await command(p.socket, { ...cmd, expectedVersion: 0 }), cmd.type).toMatchObject({
        ok: false,
        error: 'FORBIDDEN',
      });
    }
  });

  test('stale versions, oversized answers and prototype pollution are rejected', async () => {
    const r = await room();
    const anna = await join(r, 'Anna');
    await join(r, 'Ben');
    const h = await open({ kind: 'host', roomId: r.id }, hostA.cookieHeader());
    const p = await open({ kind: 'player', roomId: r.id }, anna.browser.cookieHeader());
    let v = (h.first as { view: HostView }).view.version;
    expect(await command(h.socket, { type: 'game.start', expectedVersion: v - 1 })).toMatchObject({
      ok: false,
      error: 'STALE_VERSION',
    });
    const team1 = (h.first as { view: HostView }).view.sides[0]?.id;
    expect(
      (await hostA.patch(`/api/rooms/${r.id}/participants/${anna.id}`, { teamId: team1 })).statusCode,
    ).toBe(200);
    v = (await hostA.get(`/api/rooms/${r.id}`)).json<{ game: HostView }>().game.version;
    for (const cmd of [
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
      { type: 'bid.award', sideId: team1, amount: 2 },
    ]) {
      v = (await command(h.socket, { ...cmd, expectedVersion: v })).version ?? v;
    }
    expect(await command(p.socket, { type: 'proof.submit', text: 'x'.repeat(2001) })).toMatchObject({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });
    expect(await command(p.socket, { type: 'proof.submit', text: 'y'.repeat(201) })).toMatchObject({
      ok: false,
      error: 'INVALID_PAYLOAD',
    });
    // Spieler senden nie eine Seite: das Engine-Schema erlaubt `sideId` nur der Regie.
    expect(await command(p.socket, { type: 'bid.pass', sideId: team1 })).toMatchObject({ ok: false });
    const polluted = JSON.parse(
      '{"type":"proof.submit","text":"Rot","__proto__":{"polluted":true}}',
    ) as Record<string, unknown>;
    expect(await command(p.socket, polluted)).toMatchObject({ ok: false });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const http = await app.inject({
      method: 'POST',
      url: `/api/join/${r.code}`,
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      payload: '{"name":"Evil","avatarSeed":"e","__proto__":{"polluted":true}}',
    });
    expect(http.statusCode).toBeGreaterThanOrEqual(400);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test('room pin brute force is throttled', async () => {
    const r = await room({ pin: '9876' });
    const attacker = new Browser(app, '10.99.0.1');
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (
        await attacker.post(`/api/join/${r.code}`, {
          name: `B${String(i)}`,
          avatarSeed: 'b',
          pin: String(1000 + i),
        })
      ).statusCode;
    }
    expect(last).toBe(429);
    expect(
      errorCode(await attacker.post(`/api/join/${r.code}`, { name: 'Bx', avatarSeed: 'b', pin: '9876' })),
    ).toBe('RATE_LIMITED');
  });
});
