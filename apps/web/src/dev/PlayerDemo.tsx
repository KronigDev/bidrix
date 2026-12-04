// Nur Entwicklung: siehe player-main.tsx. Die Zustände in player-views.json hat die echte Engine erzeugt (Skript im
// Bericht zu Task 17); die Seite importiert keine Engine-Laufzeit. Ein Schein-Socket liefert Zustand und Listen,
// Kommandos werden nur protokolliert und bestätigt.
import { CLIENT_EVENTS, SERVER_EVENTS, type TeamNotesState } from '@bidrix/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PlayerGame } from '../features/player/PlayerPage.tsx';
import type { NoteItem } from '../lib/notes.ts';
import { SocketFactoryProvider } from '../lib/socket-context.tsx';
import type { SocketLike } from '../lib/socket.ts';
import data from './player-views.json';

type Scene = keyof typeof data.views;
const params = new URLSearchParams(location.search);
const scene = (params.get('scene') ?? 'bidding-turn') as Scene;
const raw = data.views[scene] as unknown as {
  gameId: string;
  version: number;
  timer: { kind: string; running: boolean; deadlineAt: number | null; durationMs: number | null } | null;
  sides: { id: string }[];
  players: { id: string; sideId: string | null }[];
};

// Laufende Timer auf „jetzt“ schieben: Überlegen 3:12, Bieten 0:23, Beweisen 1:40.
const LEFT: Record<string, number> = { thinking: 192_000, bid: 23_000, proof: 100_000 };
const view = {
  ...raw,
  timer:
    raw.timer?.running && raw.timer.deadlineAt !== null
      ? { ...raw.timer, deadlineAt: Date.now() + (LEFT[raw.timer.kind] ?? 60_000) }
      : raw.timer,
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRIVATE: NoteItem[] = [
  { id: 'n-rot', text: 'Rot', used: true },
  { id: 'n-weiss', text: 'Weiß', used: false },
  { id: 'n-gruen', text: 'Grün', used: false },
  { id: 'n-schwarz', text: 'Schwarz', used: false },
  { id: 'n-gelb', text: 'Gelb', used: true },
  { id: 'n-orange', text: 'Orange', used: false },
];
const mySide = raw.players.find((p) => p.id === data.me)?.sideId ?? null;
const teammate = raw.players.find((p) => p.sideId === mySide && p.id !== data.me)?.id ?? data.me;
const TEAM: TeamNotesState | null = mySide
  ? {
      teamId: mySide,
      version: 4,
      items: [
        { id: id(1), text: 'Blau', used: true, byPlayerId: teammate },
        { id: id(2), text: 'Rot', used: true, byPlayerId: data.me },
        { id: id(3), text: 'Hellblau', used: false, byPlayerId: teammate },
        { id: id(4), text: 'Gelb', used: false, byPlayerId: teammate },
        { id: id(5), text: 'Weiß', used: false, byPlayerId: data.me },
        { id: id(6), text: 'Violett oder Lila – zählt das doppelt?', used: false, byPlayerId: teammate },
      ],
    }
  : null;

class DemoSocket implements SocketLike {
  readonly #handlers = new Map<string, ((...a: never[]) => void)[]>();
  active = true;
  constructor() {
    setTimeout(() => {
      this.#fire('connect');
      this.#fire(SERVER_EVENTS.state, { view, serverNow: Date.now(), events: [], playerId: data.me });
      this.#fire(SERVER_EVENTS.notes, { items: scene === 'lobby' ? [] : PRIVATE });
      if (TEAM && scene !== 'lobby') this.#fire(SERVER_EVENTS.teamNotes, TEAM);
    }, 0);
  }
  on(event: string, fn: (...args: never[]) => void): void {
    this.#handlers.set(event, [...(this.#handlers.get(event) ?? []), fn]);
  }
  #fire(event: string, ...args: unknown[]): void {
    for (const fn of this.#handlers.get(event) ?? []) (fn as (...a: unknown[]) => void)(...args);
  }
  emit(event: string, ...args: unknown[]): void {
    const cb = args.at(-1);
    if (typeof cb !== 'function') return;
    console.info('[demo]', event, args[0]);
    const reply =
      event === CLIENT_EVENTS.timeSync
        ? { serverNow: Date.now() }
        : event === CLIENT_EVENTS.command
          ? { ok: true, version: view.version + 1 }
          : event === CLIENT_EVENTS.teamNotes && TEAM
            ? { ok: true, state: TEAM }
            : { ok: true };
    setTimeout(() => {
      (cb as (r: unknown) => void)(reply);
    }, 120);
  }
  disconnect(): void {
    this.active = false;
  }
}

sessionStorage.removeItem('bidrix.notes.demo');
const router = createMemoryRouter([
  { path: '*', element: <PlayerGame roomId="demo" roomName="Spieleabend bei Mia" /> },
]);

export function PlayerDemo() {
  return (
    <SocketFactoryProvider factory={() => new DemoSocket()}>
      <RouterProvider router={router} />
    </SocketFactoryProvider>
  );
}
