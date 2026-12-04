import { act, renderHook } from '@testing-library/react';
import { CLIENT_EVENTS, SERVER_EVENTS } from '@bidrix/shared';
import { describe, expect, test, vi } from 'vitest';
import { offsetFromSamples } from '../src/lib/clock.ts';
import {
  playerViewOf,
  projectPlayersFor,
  projectPublic,
  type PlayersView,
  type PlayerView,
} from '@bidrix/game-engine';
import { gameState, type Step } from './game-fixtures.ts';
import { composePlayerView, GameClient, useGameSocket } from '../src/lib/socket.ts';
import { FakeSocket } from './fake-socket.ts';

type V = { gameId: string; version: number; phase: string };
const view = (version: number, gameId = 'g1'): V => ({ gameId, version, phase: 'lobby' });

function hostClient(sock = new FakeSocket()) {
  const client = new GameClient<V>({ kind: 'host', roomId: 'r1' }, () => sock, {
    ackTimeoutMs: 5000,
    syncSamples: 0,
  });
  return { client, sock };
}

describe('game socket', () => {
  test('older versions are ignored', () => {
    const { client, sock } = hostClient();
    sock.fire(SERVER_EVENTS.state, { view: view(5), serverNow: 0 });
    sock.fire(SERVER_EVENTS.state, { view: view(4), serverNow: 0 });
    expect(client.getSnapshot().view?.version).toBe(5);
    sock.fire(SERVER_EVENTS.state, { view: view(6), serverNow: 0 });
    expect(client.getSnapshot().view?.version).toBe(6);
  });

  test('a new game resets the version order', () => {
    const { client, sock } = hostClient();
    sock.fire(SERVER_EVENTS.state, { view: view(40), serverNow: 0 });
    sock.fire(SERVER_EVENTS.state, { view: view(1, 'g2'), serverNow: 0 });
    expect(client.getSnapshot().view).toMatchObject({ gameId: 'g2', version: 1 });
  });

  test('host commands carry expectedVersion and a stable actionId on retry', async () => {
    vi.useFakeTimers();
    const { client, sock } = hostClient();
    sock.fire(SERVER_EVENTS.state, { view: view(7), serverNow: 0 });
    let calls = 0;
    sock.reply = (event) =>
      event === CLIENT_EVENTS.command && ++calls === 3 ? { ok: true, version: 8 } : undefined;
    const pending = client.send({ type: 'round.intro' });
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual({ ok: true, version: 8 });
    const payloads = sock
      .sentOf(CLIENT_EVENTS.command)
      .map((a) => a[0] as { actionId: string; command: { expectedVersion: number } });
    expect(payloads).toHaveLength(3);
    expect(new Set(payloads.map((p) => p.actionId)).size).toBe(1);
    expect(payloads[0]?.command.expectedVersion).toBe(7);
  });

  test('gives up after two retries', async () => {
    vi.useFakeTimers();
    const { client, sock } = hostClient();
    const pending = client.send({ type: 'round.intro' });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toEqual({ ok: false, error: 'TIMEOUT' });
    expect(sock.sentOf(CLIENT_EVENTS.command)).toHaveLength(3);
  });

  test('player commands carry no expectedVersion', async () => {
    const sock = new FakeSocket();
    sock.reply = () => ({ ok: true, version: 3 });
    const client = new GameClient<V>({ kind: 'player', roomId: 'r1' }, () => sock, { syncSamples: 0 });
    sock.fire(SERVER_EVENTS.state, { view: view(2), serverNow: 0 });
    await client.send({ type: 'thinking.done' });
    const p = sock.sentOf(CLIENT_EVENTS.command)[0]?.[0] as { command: Record<string, unknown> };
    expect(p.command).toEqual({ type: 'thinking.done' });
  });

  test('room:kicked sets status kicked', () => {
    const { client, sock } = hostClient();
    sock.fire('connect');
    expect(client.getSnapshot().status).toBe('live');
    sock.fire(SERVER_EVENTS.kicked);
    sock.fire('disconnect', 'io server disconnect');
    expect(client.getSnapshot().status).toBe('kicked');
  });

  test('session:replaced sets status replaced', () => {
    const { client, sock } = hostClient();
    sock.fire('connect');
    sock.fire(SERVER_EVENTS.replaced);
    sock.fire('disconnect', 'io server disconnect');
    expect(client.getSnapshot().status).toBe('replaced');
  });

  test('transport loss means reconnecting, auth failure means denied', () => {
    const { client, sock } = hostClient();
    sock.fire('connect');
    sock.fire('disconnect', 'transport close');
    expect(client.getSnapshot().status).toBe('reconnecting');
    sock.active = false;
    sock.fire('connect_error', new Error('session'));
    expect(client.getSnapshot().status).toBe('denied');
  });

  test('a new game clears the event log of the previous one', () => {
    const { client, sock } = hostClient();
    sock.fire(SERVER_EVENTS.state, {
      view: { id: 'g1', version: 5 },
      serverNow: 0,
      events: [{ type: 'old' }],
    });
    sock.fire(SERVER_EVENTS.state, { view: { id: 'g1', version: 6 }, serverNow: 0, events: [] });
    expect(client.getSnapshot().events).toEqual([{ type: 'old' }]);
    sock.fire(SERVER_EVENTS.state, { view: { id: 'g2', version: 1 }, serverNow: 0, events: [] });
    expect(client.getSnapshot().events).toEqual([]);
    sock.fire(SERVER_EVENTS.state, {
      view: { id: 'g2', version: 2 },
      serverNow: 0,
      events: [{ type: 'new' }],
    });
    expect(client.getSnapshot().events).toEqual([{ type: 'new' }]);
  });

  test('events keep the last 50 and presence is tracked', () => {
    const { client, sock } = hostClient();
    for (let i = 0; i < 60; i++)
      sock.fire(SERVER_EVENTS.state, { view: view(i + 1), serverNow: 0, events: [{ type: 'x', n: i }] });
    sock.fire(SERVER_EVENTS.presence, { connected: ['p1'], hostConnected: true });
    const s = client.getSnapshot();
    expect(s.events).toHaveLength(50);
    expect(s.events.at(-1)).toMatchObject({ n: 59 });
    expect(s.presence).toEqual({ connected: ['p1'], hostConnected: true });
  });

  test('host states are completed with the question catalog they refer to', () => {
    const { client, sock } = hostClient();
    const q1 = [{ id: 'q1' }];
    const q2 = [{ id: 'q2' }];
    sock.fire(SERVER_EVENTS.catalog, { gameId: 'g1', key: 'k1', questions: q1 });
    sock.fire(SERVER_EVENTS.state, { view: { ...view(1), catalogKey: 'k1' }, serverNow: 0, events: [] });
    expect(client.getSnapshot().view).toEqual({ ...view(1), questions: q1 });
    // Ein Zustand mit unbekanntem Katalog wartet auf diesen, statt ohne Fragen angezeigt zu werden.
    sock.fire(SERVER_EVENTS.state, {
      view: { ...view(2), catalogKey: 'k2' },
      serverNow: 0,
      events: [{ type: 'e' }],
    });
    expect(client.getSnapshot().view).toEqual({ ...view(1), questions: q1 });
    sock.fire(SERVER_EVENTS.catalog, { gameId: 'g1', key: 'k2', questions: q2 });
    expect(client.getSnapshot().view).toEqual({ ...view(2), questions: q2 });
    expect(client.getSnapshot().events).toEqual([{ type: 'e' }]);
    // Ein früher gesendeter Katalog bleibt nutzbar (Verbindungsaufbau überschneidet sich mit einem Broadcast).
    sock.fire(SERVER_EVENTS.state, { view: { ...view(3), catalogKey: 'k1' }, serverNow: 0, events: [] });
    expect(client.getSnapshot().view).toEqual({ ...view(3), questions: q1 });
  });

  test('players build `me` from the shared view exactly like the engine', () => {
    const FOX = '7e1a0000-0000-4000-8000-0000000000f0';
    const OWL = '7e1a0000-0000-4000-8000-0000000000e0';
    const setup: Step[] = [
      { type: 'team.create', team: { id: FOX, name: 'Füchse', color: 'coral' } },
      { type: 'team.create', team: { id: OWL, name: 'Eulen', color: 'azure' } },
      { type: 'team.assign', playerId: 'p1', teamId: FOX },
      { type: 'team.assign', playerId: 'p2', teamId: OWL },
      { type: 'game.start' },
      { type: 'round.intro' },
      { type: 'thinking.start' },
      { type: 'thinking.end' },
    ];
    const stages: Step[][] = [
      setup.slice(0, 4),
      setup,
      [...setup, [{ type: 'bid.place', amount: 2 }, 'p1']],
      [...setup, [{ type: 'bid.place', amount: 2 }, 'p1'], [{ type: 'bid.pass' }, 'p2']],
      [
        ...setup,
        [{ type: 'bid.place', amount: 2 }, 'p1'],
        [{ type: 'bid.pass' }, 'p2'],
        [{ type: 'proof.submit', text: 'Rot' }, 'p1'],
      ],
    ];
    for (const steps of stages)
      for (const config of [{}, { listMode: 'private_only' as const }]) {
        const s = gameState(['Mia', 'Otto', 'Ida'], steps, config);
        for (const sideId of [FOX, OWL, null]) {
          const shared = projectPlayersFor(projectPublic(s), s, sideId);
          for (const id of ['p1', 'p2', 'p3'])
            expect(composePlayerView(shared, id)).toEqual(playerViewOf(shared, id));
        }
      }
  });

  test('a player broadcast that arrives before the own first state waits for the player id', () => {
    const sock = new FakeSocket();
    const client = new GameClient<PlayerView>({ kind: 'player', roomId: 'r1' }, () => sock, {
      syncSamples: 0,
    });
    const shared = (version: number): PlayersView => ({
      ...projectPlayersFor(projectPublic(gameState(['Mia', 'Otto'])), gameState(['Mia', 'Otto']), 'p1'),
      version,
    });
    sock.fire(SERVER_EVENTS.state, { view: shared(6), serverNow: 0, events: [{ type: 'e' }] });
    expect(client.getSnapshot().view).toBeNull();
    sock.fire(SERVER_EVENTS.state, { view: shared(5), serverNow: 0, events: [], playerId: 'p1' });
    expect(client.getSnapshot().view).toMatchObject({ version: 6, me: { playerId: 'p1' } });
    expect(client.getSnapshot().events).toEqual([{ type: 'e' }]);
  });

  test('team notes follow the side of the latest applied player state', () => {
    const sock = new FakeSocket();
    const client = new GameClient<PlayerView>({ kind: 'player', roomId: 'r1' }, () => sock, {
      syncSamples: 0,
    });
    const T = '7e1a0000-0000-4000-8000-0000000000f0';
    const s = gameState(
      ['Mia', 'Otto'],
      [
        { type: 'team.create', team: { id: T, name: 'Füchse', color: 'coral' } },
        { type: 'team.assign', playerId: 'p1', teamId: T },
      ],
    );
    const item = { id: '00000000-0000-4000-8000-000000000001', text: 'Rot', used: false, byPlayerId: 'p2' };
    // Vor dem ersten Zustand: kein Team bekannt → verworfen.
    sock.fire(SERVER_EVENTS.teamNotes, { teamId: T, version: 1, items: [item] });
    expect(client.teamNotes.getSnapshot().items).toEqual([]);
    sock.fire(SERVER_EVENTS.state, {
      view: projectPlayersFor(projectPublic(s), s, T),
      serverNow: 0,
      events: [],
      playerId: 'p1',
    });
    sock.fire(SERVER_EVENTS.teamNotes, { teamId: T, version: 2, items: [item] });
    expect(client.teamNotes.getSnapshot()).toMatchObject({ teamId: T, version: 2, items: [item] });
  });

  test('server offset from time sync median', async () => {
    expect(
      offsetFromSamples([
        { sentAt: 0, receivedAt: 100, serverNow: 1050 },
        { sentAt: 0, receivedAt: 20, serverNow: 1010 },
        { sentAt: 0, receivedAt: 40, serverNow: 1020 },
        { sentAt: 0, receivedAt: 10, serverNow: 9000 },
        { sentAt: 0, receivedAt: 30, serverNow: 1015 },
      ]),
    ).toBe(1000);
    let clock = 0;
    const sock = new FakeSocket();
    sock.reply = (event) => {
      if (event !== CLIENT_EVENTS.timeSync) return undefined;
      clock += 10;
      return { serverNow: clock + 2_000 };
    };
    const client = new GameClient<V>({ kind: 'spectator', token: 't' }, () => sock, {
      syncSamples: 5,
      now: () => clock,
    });
    sock.fire('connect');
    await vi.waitFor(() => {
      expect(sock.sentOf(CLIENT_EVENTS.timeSync)).toHaveLength(5);
    });
    await vi.waitFor(() => {
      expect(client.getSnapshot().serverOffsetMs).toBe(2_005);
    });
  });

  test('hook exposes the snapshot and closes on unmount', () => {
    const sock = new FakeSocket();
    const { result, unmount } = renderHook(() =>
      useGameSocket<V>({ kind: 'display', token: 'abc' }, { connect: () => sock, syncSamples: 0 }),
    );
    expect(result.current.status).toBe('connecting');
    act(() => {
      sock.fire(SERVER_EVENTS.state, { view: view(3), serverNow: 0 });
    });
    expect(result.current.view?.version).toBe(3);
    unmount();
    expect(sock.disconnected).toBe(true);
  });
});
