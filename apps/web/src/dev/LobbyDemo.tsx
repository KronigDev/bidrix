// Nur Entwicklung: siehe lobby-main.tsx. Texte der Rahmenseite sind fest verdrahtet (keine i18n-Schlüssel).
// Der Zustand ist eine kleine Nachbildung der Lobby-Felder des Regie-Zustands (Seiten, Spieler, Version); die
// HTTP-Routen der Lobby werden im Browser beantwortet. Die Engine selbst bleibt aus dem Web-Code heraus.
import type { HostView, PlayerState, SideState } from '@bidrix/game-engine';
import { DEFAULT_GAME_CONFIG, type GameConfig, type TeamColor } from '@bidrix/shared';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { RoomInfo } from '../features/host/InvitePanel.tsx';
import { Lobby } from '../features/host/Lobby.tsx';
import type { Command } from '../lib/socket.ts';
import { Toaster } from '../ui/index.ts';

const ROOM: RoomInfo = {
  id: '00000000-0000-4000-8000-0000000000aa',
  code: 'KX7P2M',
  name: 'Spieleabend bei Mia',
  status: 'open',
  locked: false,
  hasPin: false,
  spectatorsEnabled: true,
  questionSetId: 'set',
  spectatorToken: 'spectate-demo-token',
  displayToken: 'display-demo-token',
  joinUrl: `${location.origin}/join/KX7P2M`,
  createdAt: new Date().toISOString(),
};

interface Demo {
  version: number;
  config: GameConfig;
  sides: SideState[];
  players: PlayerState[];
}

const side = (id: string, name: string, color: TeamColor, position: number): SideState => ({
  id,
  name,
  color,
  position,
  score: 0,
  thinkingDone: false,
});
const person = (id: string, name: string, joinOrder: number, sideId: string | null, hostManaged = false) => ({
  id,
  name,
  avatarSeed: name,
  joinOrder,
  sideId,
  ready: joinOrder % 2 === 0,
  thinkingDone: false,
  removed: false,
  hostManaged,
});

function initial(solo: boolean): Demo {
  return {
    version: 1,
    config: { ...DEFAULT_GAME_CONFIG, teamMode: solo ? 'solo' : 'teams' },
    sides: solo
      ? []
      : [side('t1', 'Füchse', 'coral', 0), side('t2', 'Eulen', 'azure', 1), side('t3', 'Team 3', 'lime', 2)],
    players: [
      person('p0', 'Anna', 0, solo ? null : 't1'),
      person('p1', 'Ben', 1, solo ? null : 't2'),
      person('p2', 'Cem', 2, null),
      person('p3', 'Dana', 3, null),
      person('p4', 'Eli', 4, null),
      person('p5', 'Fritzi Langenamen-Schulze', 5, null),
      person('g1', 'Opa Kurt', 6, solo ? null : 't2', true),
    ],
  };
}

let state = initial(new URLSearchParams(location.search).get('mode') === 'solo');
const listeners = new Set<() => void>();
function update(fn: (s: Demo) => Omit<Demo, 'version'>): number {
  state = { ...fn(state), version: state.version + 1 };
  for (const l of listeners) l();
  return state.version;
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function route(method: string, url: string, body: Record<string, unknown>): Response {
  const base = `/api/rooms/${ROOM.id}`;
  if (url === '/api/session/csrf') return json(200, { token: 'demo' });
  if (method === 'POST' && url === `${base}/teams`) {
    const id = crypto.randomUUID();
    const version = update((s) => ({
      ...s,
      sides: [...s.sides, side(id, String(body.name), body.color as TeamColor, s.sides.length)],
    }));
    return json(201, { version, team: { id } });
  }
  const team = /\/teams\/([^/]+)$/u.exec(url)?.[1];
  if (team && method === 'PATCH') {
    const version = update((s) => ({
      ...s,
      sides: s.sides.map((x) => (x.id === team ? { ...x, ...(body as Partial<SideState>) } : x)),
    }));
    return json(200, { version });
  }
  if (team && method === 'DELETE') {
    const version = update((s) => ({
      ...s,
      sides: s.sides.filter((x) => x.id !== team).map((x, position) => ({ ...x, position })),
      players: s.players.map((p) => (p.sideId === team ? { ...p, sideId: null } : p)),
    }));
    return json(200, { version });
  }
  if (method === 'POST' && url === `${base}/participants`) {
    const name = String(body.name);
    if (state.players.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      return json(409, { error: { code: 'NAME_TAKEN', message: 'demo' } });
    const id = crypto.randomUUID();
    const version = update((s) => ({
      ...s,
      players: [...s.players, person(id, name, s.players.length, null, true)],
    }));
    return json(201, { version, participant: { id, name } });
  }
  const pid = /\/participants\/([^/]+)$/u.exec(url)?.[1];
  if (pid && method === 'PATCH') {
    const teamId = body.teamId as string | null;
    const version = update((s) => ({
      ...s,
      players: s.players.map((p) => (p.id === pid ? { ...p, sideId: teamId } : p)),
    }));
    return json(200, { version });
  }
  return json(404, { error: { code: 'NOT_FOUND', message: 'demo' } });
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
  const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
  await new Promise((r) => setTimeout(r, 250));
  return route(init?.method ?? 'GET', url, body);
};

/** Socket-Kommandos der Lobby (Umbenennen, Entfernen, Start) direkt auf den Demo-Zustand. */
function runCommand(c: Command): Promise<boolean> {
  if (c.type === 'player.rename')
    update((s) => ({
      ...s,
      players: s.players.map((p) => (p.id === c.playerId ? { ...p, name: String(c.name) } : p)),
    }));
  if (c.type === 'player.remove')
    update((s) => ({ ...s, players: s.players.filter((p) => p.id !== c.playerId) }));
  return Promise.resolve(true);
}
const cmd = { run: runCommand, runAck: () => Promise.resolve(null), isBusy: () => false };

export function LobbyDemo() {
  const { t } = useTranslation();
  const demo = useSyncExternalStore(subscribe, () => state);
  // Nur die Felder, die die Lobby liest; der Rest des Regie-Zustands spielt hier keine Rolle.
  const view = { ...demo, phase: 'lobby', sidesFrozen: false } as unknown as HostView;
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        <h1 className="font-display text-2xl font-bold tracking-tight">{ROOM.name}</h1>
      </div>
      <Lobby
        room={ROOM}
        view={view}
        presence={{ connected: ['p0', 'p1', 'p2', 'p4'], hostConnected: true }}
        cmd={cmd}
      />
      <Toaster closeLabel={t('common.close')} />
    </div>
  );
}
