// Nur Entwicklung: siehe control-main.tsx. Texte der Rahmenseite sind fest verdrahtet (keine i18n-Schlüssel).
// Die Zustände in control-views.json hat die echte Engine erzeugt (Skript im Bericht zu Task 16); die Seite selbst
// importiert keine Engine-Laufzeit. Kommandos werden nur protokolliert und bestätigt.
import type { HostView } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import { Control } from '../features/host/Control.tsx';
import type { RoomInfo } from '../features/host/InvitePanel.tsx';
import type { Command, GameEvent, GameSocketApi } from '../lib/socket.ts';
import { TeamNotesStore } from '../lib/team-notes.ts';
import { Toaster } from '../ui/index.ts';
import data from './control-views.json';

const ROOM: RoomInfo = {
  id: '00000000-0000-4000-8000-0000000000aa',
  code: 'KX7P2M',
  name: 'Spieleabend bei Mia',
  status: 'playing',
  locked: false,
  hasPin: false,
  spectatorsEnabled: true,
  questionSetId: 'set',
  spectatorToken: null,
  displayToken: 'display-demo-token',
  joinUrl: `${location.origin}/join/KX7P2M`,
  createdAt: new Date().toISOString(),
};

type Scene = keyof typeof data.views;
const params = new URLSearchParams(location.search);
const scene = (params.get('scene') ?? 'bidding') as Scene;
const raw = data.views[scene] as unknown as { view: HostView; events: GameEvent[] };
// Zeitachse der Demo auf „jetzt“ schieben, damit laufende Timer sinnvoll anzeigen.
const shift = Date.now() - data.startedAt - 60_000;
const timer = raw.view.timer;
const view: HostView = {
  ...raw.view,
  timer: timer && timer.deadlineAt !== null ? { ...timer, deadlineAt: timer.deadlineAt + shift } : timer,
};
// Ereignisse behalten ihre Zeitmarken: der Zeitablauf-Pass wird über die Zeitmarke der Gebotshistorie erkannt.
const events = raw.events;

const send = (c: Command) => {
  console.info('[demo] command', c);
  return Promise.resolve({ ok: true as const, version: view.version + 1 });
};
const socket: GameSocketApi<HostView> = {
  view,
  status: 'live',
  presence: { connected: ['p1', 'p3', 'p4', 'p5'], hostConnected: true },
  events,
  serverOffsetMs: 0,
  notesIn: null,
  send,
  saveNotes: () => Promise.resolve({ ok: true }),
  teamNotes: new TeamNotesStore(() => Promise.resolve({ ok: false, error: 'FORBIDDEN' })),
};
const cmd = {
  run: (c: Command) => send(c).then(() => true),
  runAck: (c: Command) => send(c),
  isBusy: () => false,
};

export function ControlDemo() {
  const { t } = useTranslation();
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <div className="lx-on-board sticky top-0 z-30 flex h-14 items-center px-6 font-display font-bold">
        Bidrix · Demo „{scene}“
      </div>
      <div className="mx-auto flex max-w-[100rem] items-center gap-x-4 px-4 pt-3 sm:px-6">
        <span className="text-sm text-muted">← Übersicht</span>
        <h1 className="truncate font-display text-lg font-bold tracking-tight">{ROOM.name}</h1>
      </div>
      <Control room={ROOM} view={view} socket={socket} cmd={cmd} />
      <Toaster closeLabel={t('common.close')} />
    </div>
  );
}
