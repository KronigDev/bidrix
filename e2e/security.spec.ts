/**
 * Sicherheit gegen den echten Server (§32 „zusätzlich“): unerlaubte HTTP-Aufrufe, fremde Räume, geheime Lösungen,
 * fremde Notizen, manipulierte Socket-Kommandos, doppelte Punktetransaktionen, Raumisolation.
 * Eigener Stack, damit der Test unabhängig von anderen Specs läuft.
 */
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startStack, type Stack } from '../apps/web/scripts/stack.ts';
import { HttpClient, LiveClient } from '../scripts/load/client.ts';
import { hostCommand, SET, setFile } from './helpers.ts';

interface View {
  version: number;
  phase: string;
  questions?: { answers: { id: string; text: string }[] }[];
  round?: { questionIndex: number; activePlayerId: string | null } | null;
  players: { id: string; name: string; score: number; ready?: boolean }[];
}

let stack: Stack;
let modA: HttpClient;
let modB: HttpClient;
let roomA: { id: string; code: string };
let roomB: { id: string; code: string };
const clients: LiveClient<View>[] = [];

const PW = 'sicherheit-e2e-2026';
const secretTexts = [SET.q1, SET.q2].flatMap((q) => q.answers.flatMap((a) => [a.text, ...a.aliases]));

async function status(
  method: string,
  path: string,
  opts: { cookie?: string; csrf?: string; body?: unknown } = {},
) {
  const r = await fetch(`${stack.origin}${path}`, {
    method,
    headers: {
      origin: stack.origin,
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
      ...(opts.csrf ? { 'x-bidrix-csrf': opts.csrf } : {}),
      ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
  return r.status;
}

async function live(
  auth: Record<string, unknown>,
  http?: HttpClient,
  onEvent?: (event: string, ...args: unknown[]) => void,
): Promise<LiveClient<View>> {
  const c = await LiveClient.connect<View>(
    stack.origin,
    stack.origin,
    auth,
    http?.cookieHeader() ?? '',
    onEvent,
  );
  clients.push(c);
  return c;
}

/** Sammelt alle Nachrichten eines Sockets als Text – ab der ersten, auch dem Anfangszustand. */
function recorder() {
  const seen: string[] = [];
  return {
    on: (_event: string, ...args: unknown[]) => {
      seen.push(JSON.stringify(args));
    },
    text: () => seen.join('\n'),
    count: () => seen.length,
  };
}

async function join(code: string, name: string): Promise<HttpClient> {
  const p = new HttpClient(stack.origin, stack.origin);
  await p.request('POST', `/api/join/${code}`, { name, avatarSeed: name });
  return p;
}

const settle = () => new Promise((r) => setTimeout(r, 400));

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  stack = await startStack({ port: 8093 });
  const admin = new HttpClient(stack.origin, stack.origin);
  await admin.request('POST', '/api/setup', { token: stack.setupToken, username: 'admin', password: PW });
  await admin.request('POST', '/api/auth/login', { username: 'admin', password: PW });
  for (const u of ['mod-a', 'mod-b'])
    await admin.request('POST', '/api/admin/users', { username: u, role: 'moderator', password: PW });
  modA = new HttpClient(stack.origin, stack.origin);
  await modA.request('POST', '/api/auth/login', { username: 'mod-a', password: PW });
  modB = new HttpClient(stack.origin, stack.origin);
  await modB.request('POST', '/api/auth/login', { username: 'mod-b', password: PW });
  const { id } = await modA.request<{ id: string }>('POST', '/api/question-sets/import/json', setFile());
  await modA.request('POST', `/api/question-sets/${id}/publish`);
  // Sets gehören ihrem Eigentümer; Moderator B spielt eine eigene Kopie.
  const { id: idB } = await modB.request<{ id: string }>('POST', '/api/question-sets/import/json', setFile());
  await modB.request('POST', `/api/question-sets/${idB}/publish`);
  const mk = async (c: HttpClient, name: string, questionSetId: string) =>
    (
      await c.request<{ room: { id: string; code: string } }>('POST', '/api/rooms', {
        name,
        questionSetId,
        spectatorsEnabled: true,
        config: { rounds: 1 },
      })
    ).room;
  roomA = await mk(modA, 'Raum A', id);
  roomB = await mk(modB, 'Raum B', idB);
});

test.afterAll(async () => {
  for (const c of clients) c.close();
  await stack.stop();
});

test('unerlaubte HTTP-Aufrufe werden abgewiesen', async () => {
  expect(await status('GET', '/api/rooms')).toBe(401);
  expect(await status('GET', `/api/rooms/${roomA.id}`)).toBe(401);
  expect(await status('GET', '/api/admin/users', { cookie: modA.cookieHeader() })).toBe(403);
  // Schreibender Aufruf ohne CSRF-Token
  expect([401, 403]).toContain(
    await status('POST', '/api/rooms', { cookie: modA.cookieHeader(), body: { name: 'x' } }),
  );
  // Spieler-Cookie ist keine Moderatorsitzung
  const player = await join(roomA.code, 'Neugier');
  expect(await status('GET', `/api/rooms/${roomA.id}`, { cookie: player.cookieHeader() })).toBe(401);
  expect(await status('GET', '/api/question-sets', { cookie: player.cookieHeader() })).toBe(401);
});

test('fremde Räume: weder per HTTP noch per Socket erreichbar', async () => {
  expect([403, 404]).toContain(
    await status('GET', `/api/rooms/${roomA.id}`, { cookie: modB.cookieHeader() }),
  );
  await expect(live({ kind: 'host', roomId: roomA.id }, modB)).rejects.toThrow();
  // Spieler aus Raum B kommt nicht in Raum A
  const pb = await join(roomB.code, 'Gast-B');
  await expect(live({ kind: 'player', roomId: roomA.id }, pb)).rejects.toThrow();
});

test('Spieler und Präsentation erhalten keine geheimen Lösungen und keine fremden Notizen', async () => {
  const p1 = await join(roomA.code, 'Pia');
  const p2 = await join(roomA.code, 'Paul');
  const host = await live({ kind: 'host', roomId: roomA.id }, modA);
  const s1 = await live({ kind: 'player', roomId: roomA.id }, p1);
  const seenP2 = recorder();
  const seenDisplay = recorder();
  const seenWatch = recorder();
  await live({ kind: 'player', roomId: roomA.id }, p2, seenP2.on);
  const { room } = await modA.request<{ room: { displayToken: string; spectatorToken: string | null } }>(
    'GET',
    `/api/rooms/${roomA.id}`,
  );
  expect(room.spectatorToken).toBeTruthy();
  await live({ kind: 'display', token: room.displayToken }, undefined, seenDisplay.on);
  await live({ kind: 'spectator', token: room.spectatorToken ?? '' }, undefined, seenWatch.on);
  await settle();
  // Der Anfangszustand wurde mitgeschnitten.
  for (const r of [seenP2, seenDisplay, seenWatch]) expect(r.count()).toBeGreaterThan(0);
  for (const type of ['game.start', 'round.intro', 'thinking.start'])
    expect(await hostCommand(host, { type }), type).toMatchObject({ ok: true });
  expect(await s1.notes([{ id: randomUUID(), text: 'Pias-Geheimnotiz', used: false }])).toMatchObject({
    ok: true,
  });
  await settle();
  // Host sieht die Lösungen (Gegenprobe, dass die Texte überhaupt im Spiel sind) …
  expect(JSON.stringify(host.view)).toContain(SET.q1.answers[0].text);
  // … Spieler und Präsentation nicht.
  for (const text of [...secretTexts, 'Pias-Geheimnotiz']) {
    expect(seenP2.text(), `Spieler 2 sah ${text}`).not.toContain(text);
    expect(seenDisplay.text(), `Präsentation sah ${text}`).not.toContain(text);
    expect(seenWatch.text(), `Zuschauer sah ${text}`).not.toContain(text);
  }
  expect(JSON.stringify(s1.view)).not.toContain(SET.q1.answers[1].text);
  // Notizen-HTTP-Endpunkte gibt es für fremde Spieler nicht: der Socket liefert nur die eigene Liste.
  expect(seenP2.text()).not.toContain('Pias-Geheimnotiz');
});

test('manipulierte Kommandos von Spielern werden abgewiesen', async () => {
  const p = await join(roomB.code, 'Mallory');
  const s = await live({ kind: 'player', roomId: roomB.id }, p);
  await settle();
  for (const type of ['game.start', 'game.end', 'timer.expire', 'score.adjust', 'round.end'])
    expect(await s.command({ type }), type).toMatchObject({ ok: false, error: 'FORBIDDEN' });
  // Kaputte Nutzlasten
  const bad = (await s.socket
    .timeout(5000)
    .emitWithAck('game:command', { actionId: 'keine-uuid', command: { type: 'player.ready' } })) as {
    ok: boolean;
  };
  expect(bad.ok).toBe(false);
  // „Bereit“ für einen anderen Spieler zu melden ist nicht möglich: playerId kommt aus der Sitzung.
  const other = await join(roomB.code, 'Opfer');
  const os = await live({ kind: 'player', roomId: roomB.id }, other);
  await settle();
  const victimId = os.view?.players.find((x) => x.name === 'Opfer')?.id;
  const r = await s.command({ type: 'player.ready', ready: true, playerId: victimId });
  if (r.ok) {
    await settle();
    expect(os.view?.players.find((x) => x.id === victimId)?.ready ?? false).toBe(false);
  } else expect(r.ok).toBe(false);
});

test('doppelte actionId wertet nur einmal; parallele Räume bleiben isoliert', async () => {
  const p = await join(roomB.code, 'Dana');
  const host = await live({ kind: 'host', roomId: roomB.id }, modB);
  const ps = await live({ kind: 'player', roomId: roomB.id }, p);
  const hostA = await live({ kind: 'host', roomId: roomA.id }, modA);
  await settle();
  const versionA = hostA.view?.version ?? -1;
  const run = async (command: Record<string, unknown>) => {
    const r = await hostCommand(host, command);
    expect(r, String(command.type)).toMatchObject({ ok: true });
  };
  for (const type of ['game.start', 'round.intro', 'thinking.start', 'thinking.end', 'turns.open'])
    await run({ type });
  await settle();
  if (host.view?.phase === 'player_select') {
    const first = host.view.players.find((x) => x.name === 'Dana')?.id;
    await run({ type: 'turn.start', playerId: first });
    await settle();
  }
  const dana = () => host.view?.players.find((x) => x.name === 'Dana');
  const active = host.view?.round?.activePlayerId;
  expect(active).toBe(dana()?.id);
  expect(
    await ps.command({ type: 'answer.submit', text: SET.q1.answers[0].text, noteItemId: null }),
  ).toMatchObject({
    ok: true,
  });
  await settle();
  const answerId = host.view?.questions?.[0]?.answers[0]?.id;
  const payload = {
    actionId: randomUUID(),
    command: { type: 'answer.judge', verdict: 'correct', answerId, expectedVersion: host.view?.version },
  };
  const first = (await host.socket.timeout(5000).emitWithAck('game:command', payload)) as {
    ok: boolean;
    version?: number;
  };
  const again = (await host.socket.timeout(5000).emitWithAck('game:command', payload)) as {
    ok: boolean;
    version?: number;
  };
  expect(first.ok).toBe(true);
  expect(again).toEqual(first);
  await settle();
  expect(dana()?.score).toBe(1);
  // Raum A hat von alldem nichts mitbekommen.
  expect(hostA.view?.version).toBe(versionA);
});
