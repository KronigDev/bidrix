import { CLIENT_EVENTS, SERVER_EVENTS, type GameConfig, type TeamNotesState } from '@bidrix/shared';
import {
  projectPlayersFor,
  projectPublic,
  sideOfPlayer,
  type GameState,
  type PlayersView,
} from '@bidrix/game-engine';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, test } from 'vitest';
import { Providers } from '../src/app/providers.tsx';
import { routes } from '../src/app/router.tsx';
import { SocketFactoryProvider } from '../src/lib/socket-context.tsx';
import { FakeSocket } from './fake-socket.ts';
import { gameState, type Step } from './game-fixtures.ts';
import { err, stubFetch } from './render.tsx';

/** Mia (p1) spielt bei den Füchsen, Otto (p2) bei den Eulen. Runde 1 eröffnen die Füchse (rotate). */
const ME = 'p1';
const FOX = '7e1a0000-0000-4000-8000-0000000000f0';
const OWL = '7e1a0000-0000-4000-8000-0000000000e0';
const SETUP: Step[] = [
  { type: 'team.create', team: { id: FOX, name: 'Füchse', color: 'coral' } },
  { type: 'team.create', team: { id: OWL, name: 'Eulen', color: 'azure' } },
  { type: 'team.assign', playerId: 'p1', teamId: FOX },
  { type: 'team.assign', playerId: 'p2', teamId: OWL },
];
const START: Step[] = [{ type: 'game.start' }, { type: 'round.intro' }, { type: 'thinking.start' }];
const THINKING: Step[] = [...SETUP, ...START];
const BIDDING: Step[] = [...THINKING, { type: 'thinking.end' }];

function state(steps: Step[], config: Partial<GameConfig> = {}): GameState {
  return gameState(['Mia', 'Otto'], steps, config);
}

/** Drahtformat wie vom Server: die Projektion der eigenen Seite (`me` baut der Client). */
function wire(s: GameState, playerId = ME): PlayersView {
  return projectPlayersFor(projectPublic(s), s, sideOfPlayer(s, playerId));
}

const ME_RESPONSE = {
  participant: { id: ME, name: 'Mia', avatarSeed: 'Mia' },
  roomId: 'r1',
  roomName: 'Spieleabend',
};

type Reply = (event: string, payload: unknown) => unknown;

function renderPlayer(reply?: Reply) {
  const calls = stubFetch({
    'GET /api/play/r1/me': [200, ME_RESPONSE],
    'POST /api/play/r1/leave': [204, null],
  });
  const sock = new FakeSocket();
  sock.reply = (event, payload) => {
    const custom = reply?.(event, payload);
    if (custom !== undefined) return custom;
    if (event === CLIENT_EVENTS.timeSync) return { serverNow: Date.now() };
    if (event === CLIENT_EVENTS.command) return { ok: true, version: 99 };
    if (event === CLIENT_EVENTS.notes) return { ok: true };
    return undefined;
  };
  const router = createMemoryRouter(routes, { initialEntries: ['/play/r1'] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Providers client={client}>
      <SocketFactoryProvider factory={() => sock}>
        <RouterProvider router={router} />
      </SocketFactoryProvider>
    </Providers>,
  );
  let named = false;
  const push = (s: GameState) => {
    act(() => {
      sock.fire(SERVER_EVENTS.state, {
        view: wire(s),
        serverNow: Date.now(),
        events: [],
        ...(named ? {} : { playerId: ME }),
      });
    });
    named = true;
  };
  const teamNotes = (st: TeamNotesState) => {
    act(() => {
      sock.fire(SERVER_EVENTS.teamNotes, st);
    });
  };
  const connect = async (s: GameState) => {
    await waitFor(() => {
      expect(sock.handlers.size).toBeGreaterThan(0);
    });
    act(() => {
      sock.fire('connect');
    });
    push(s);
  };
  const commands = () =>
    sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);
  return { sock, router, calls, push, connect, commands, teamNotes };
}

const band = () => screen.getByRole('region', { name: 'Spielstand' });
const nid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('status band', () => {
  test('shows phase, side at turn, current bid, time and own score', async () => {
    const { connect, push } = renderPlayer();
    await connect(state(BIDDING, { bidSeconds: 30 }));
    const b = await screen.findByRole('region', { name: 'Spielstand' });
    expect(within(b).getByText('Bieten')).toBeTruthy();
    expect(within(b).getByText('Ihr seid dran')).toBeTruthy();
    // Die Engine-Zeit der Fixtures liegt in der Vergangenheit: geprüft wird, dass die Bietzeit läuft und angezeigt wird.
    expect(within(b).getByRole('timer', { name: 'Bietzeit' }).textContent).toMatch(/^\d+:\d\d$/u);
    expect(within(b).getByText('Eure Punkte').parentElement?.textContent).toContain('0');

    push(state([...BIDDING, [{ type: 'bid.place', amount: 4 }, 'p1']], { bidSeconds: 30 }));
    // Bezeichnung zuerst und ungekürzt, nur der Name kürzt.
    const turnName = within(band()).getByText('Eulen');
    expect(turnName.className).toContain('truncate');
    expect(turnName.parentElement?.textContent).toBe('Am Zug: Eulen');
    expect(within(band()).getByText('Am Zug:').className).toContain('shrink-0');
    const high = within(band()).getByText('Höchstgebot').parentElement;
    expect(high?.textContent).toContain('4');
    expect(high?.textContent).toContain('Füchse');
  });

  test('thinking without time limit shows no countdown', async () => {
    const { connect } = renderPlayer();
    await connect(state(THINKING, { thinkingSeconds: null }));
    const b = await screen.findByRole('region', { name: 'Spielstand' });
    expect(within(b).getByText('Überlegen')).toBeTruthy();
    expect(within(b).getByText('Ohne Zeitlimit')).toBeTruthy();
    expect(within(b).queryByRole('timer')).toBeNull();
  });
});

describe('bidding', () => {
  test('stepper starts at the minimum bid, +N uses the increment, − stops at the minimum', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(state(BIDDING, { minBid: 2, bidIncrement: 2 }));
    const amount = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Gebot' });
    expect(amount.value).toBe('2');
    const minus = screen.getByRole('button', { name: 'Gebot um 2 senken' });
    expect((minus as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Gebot um 2 erhöhen' }));
    await user.click(screen.getByRole('button', { name: 'Gebot um 2 erhöhen' }));
    expect(amount.value).toBe('6');
    await user.click(minus);
    expect(amount.value).toBe('4');
    // Zwischenwert: „−“ bleibt aktiv und landet auf dem Minimum statt darunter.
    await user.clear(amount);
    await user.type(amount, '3');
    expect((minus as HTMLButtonElement).disabled).toBe(false);
    await user.click(minus);
    expect(amount.value).toBe('2');
    expect((minus as HTMLButtonElement).disabled).toBe(true);
    await user.clear(amount);
    await user.type(amount, '4');
    // Obergrenze = Länge der Lösungsliste (6).
    await user.click(screen.getByRole('button', { name: 'Gebot um 2 erhöhen' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Gebot um 2 erhöhen' }).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '6 bieten' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'bid.place', amount: 6 });
    });
  });

  test('pass is disabled before the opening bid, with a reason', async () => {
    const { connect } = renderPlayer();
    await connect(state(BIDDING));
    const pass = await screen.findByRole('button', { name: 'Passen' });
    expect((pass as HTMLButtonElement).disabled).toBe(true);
    expect(pass.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Passen geht erst nach dem Eröffnungsgebot.')).toBeTruthy();
  });

  test('not at turn: everything disabled with the reason; the minimum follows the high bid', async () => {
    const { connect } = renderPlayer();
    await connect(state([...BIDDING, [{ type: 'bid.place', amount: 3 }, 'p1']]));
    const bid = await screen.findByRole('button', { name: '4 bieten' });
    expect((bid as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Passen' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Gebot' }).disabled).toBe(true);
    expect(screen.getByText('Am Zug: Eulen – ihr wartet.')).toBeTruthy();
  });

  test('a typed bid outside the range blocks the bid with a reason', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(state(BIDDING));
    const amount = await screen.findByRole('textbox', { name: 'Gebot' });
    await user.clear(amount);
    await user.type(amount, '9');
    expect(screen.getByText('Höchstens 6.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '9 bieten' }).disabled).toBe(true);
    await user.clear(amount);
    await user.type(amount, '5{Enter}');
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'bid.place', amount: 5 });
    });
  });

  test('the range label shows the cap from the answer count', async () => {
    const { connect } = renderPlayer();
    await connect(state(BIDDING));
    expect(await screen.findByText('Mindestens 1 · höchstens 6')).toBeTruthy();
  });

  test('with maxBid unlimited the range label hides the schema cap', async () => {
    const { connect } = renderPlayer();
    await connect(state(BIDDING, { maxBid: 'unlimited' }));
    expect(await screen.findByText('Mindestens 1')).toBeTruthy();
    expect(screen.queryByText(/höchstens/u)).toBeNull();
  });

  test('a double tap sends one bid while the first is in flight', async () => {
    const user = userEvent.setup();
    let release: (() => void) | null = null;
    const { connect, commands, sock } = renderPlayer();
    // Erste Bestätigung bleibt aus, bis der Test sie freigibt.
    sock.reply = (event) => {
      if (event === CLIENT_EVENTS.command) {
        return undefined;
      }
      if (event === CLIENT_EVENTS.timeSync) return { serverNow: Date.now() };
      return undefined;
    };
    const origEmit = sock.emit.bind(sock);
    sock.emit = (event: string, ...args: unknown[]) => {
      origEmit(event, ...args);
      const cb = args.at(-1);
      if (event === CLIENT_EVENTS.command && typeof cb === 'function')
        release = () => {
          (cb as (a: unknown) => void)({ ok: true, version: 50 });
        };
    };
    await connect(state(BIDDING));
    const bid = await screen.findByRole('button', { name: '1 bieten' });
    await user.dblClick(bid);
    await user.click(bid);
    expect(commands().filter((c) => c.type === 'bid.place')).toHaveLength(1);
    act(() => {
      release?.();
    });
  });

  test('pass after the opening bid sends bid.pass without a side', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    // Mia bei den Eulen: die Füchse eröffnen, dann sind die Eulen dran.
    const s = state([
      { type: 'team.create', team: { id: FOX, name: 'Füchse', color: 'coral' } },
      { type: 'team.create', team: { id: OWL, name: 'Eulen', color: 'azure' } },
      { type: 'team.assign', playerId: 'p1', teamId: OWL },
      { type: 'team.assign', playerId: 'p2', teamId: FOX },
      ...START,
      { type: 'thinking.end' },
      [{ type: 'bid.place', amount: 2 }, 'p2'],
    ]);
    await connect(s);
    expect(await screen.findByRole('textbox', { name: 'Gebot' })).toHaveProperty('value', '3');
    await user.click(screen.getByRole('button', { name: 'Passen' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'bid.pass' });
    });
  });

  test('the bid history lists bids and passes, newest first', async () => {
    const { connect } = renderPlayer();
    await connect(state([...BIDDING, [{ type: 'bid.place', amount: 3 }, 'p1']]));
    const ladder = await screen.findByRole('list', { name: 'Gebote' });
    expect(within(ladder).getAllByRole('listitem')[0]?.textContent).toContain('Füchse');
    expect(within(ladder).getAllByRole('listitem')[0]?.textContent).toContain('3');
  });
});

describe('thinking and lists', () => {
  test('"Wir sind fertig" toggles thinking.done; its state comes from the side flag', async () => {
    const user = userEvent.setup();
    const { connect, commands, push } = renderPlayer();
    await connect(state(THINKING));
    const done = await screen.findByRole('button', { name: 'Wir sind fertig' });
    expect(done.getAttribute('aria-pressed')).toBe('false');
    await user.click(done);
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'thinking.done', done: true });
    });
    push(state([...THINKING, [{ type: 'thinking.done', done: true }, 'p1']]));
    expect(screen.getByRole('button', { name: 'Wir sind fertig' }).getAttribute('aria-pressed')).toBe('true');
  });

  test('tabs follow listMode; solo has no team list', async () => {
    const { connect, push } = renderPlayer();
    await connect(state(THINKING));
    const tabs = await screen.findByRole('tablist', { name: 'Listen' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual([expect.stringContaining('Meine Liste'), expect.stringContaining('Teamliste')]);
    push({ ...state(THINKING, { listMode: 'team_only' }), version: 100 });
    expect(screen.queryByRole('tab', { name: /Meine Liste/u })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Teamliste' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'In die Teamliste schreiben' })).toBeTruthy();
    push({ ...state(THINKING, { listMode: 'private_only' }), version: 101 });
    expect(screen.queryByRole('tab', { name: /Teamliste/u })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Neue Antwort notieren' })).toBeTruthy();
    push({ ...state(START, { teamMode: 'solo' }), version: 102 });
    expect(screen.queryByRole('tablist', { name: 'Listen' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Neue Antwort notieren' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ich bin fertig' })).toBeTruthy();
  });

  test('a half-typed note survives switching tabs', async () => {
    const user = userEvent.setup();
    const { connect } = renderPlayer();
    await connect(state(THINKING));
    await user.type(await screen.findByRole('textbox', { name: 'Neue Antwort notieren' }), 'Halb');
    await user.click(screen.getByRole('tab', { name: /Teamliste/u }));
    await user.type(screen.getByRole('textbox', { name: 'In die Teamliste schreiben' }), 'Team');
    await user.click(screen.getByRole('tab', { name: /Meine Liste/u }));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Neue Antwort notieren' }).value).toBe(
      'Halb',
    );
    expect(screen.queryByRole('textbox', { name: 'In die Teamliste schreiben' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: /Teamliste/u }));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'In die Teamliste schreiben' }).value).toBe(
      'Team',
    );
  });

  test('team list: server state, optimistic add, ack reconciles', async () => {
    const user = userEvent.setup();
    let ack: ((a: unknown) => void) | null = null;
    const { connect, teamNotes, sock } = renderPlayer();
    const origEmit = sock.emit.bind(sock);
    sock.emit = (event: string, ...args: unknown[]) => {
      origEmit(event, ...args);
      const cb = args.at(-1);
      if (event === CLIENT_EVENTS.teamNotes && typeof cb === 'function') ack = cb as (a: unknown) => void;
    };
    await connect(state(THINKING));
    teamNotes({
      teamId: FOX,
      version: 2,
      items: [{ id: nid(1), text: 'Rot', used: false, byPlayerId: 'p2' }],
    });
    // Fremdes Team: wird verworfen.
    teamNotes({
      teamId: OWL,
      version: 9,
      items: [{ id: nid(9), text: 'Geheim', used: false, byPlayerId: 'p2' }],
    });
    await user.click(await screen.findByRole('tab', { name: /Teamliste/u }));
    const list = screen.getByRole('list', { name: 'Teamliste' });
    expect(within(list).getByText('Rot')).toBeTruthy();
    expect(screen.queryByText('Geheim')).toBeNull();

    await user.type(screen.getByRole('textbox', { name: 'In die Teamliste schreiben' }), 'Gelb{Enter}');
    expect(within(screen.getByRole('list', { name: 'Teamliste' })).getByText('Gelb')).toBeTruthy();
    const sent = sock.sentOf(CLIENT_EVENTS.teamNotes)[0]?.[0] as {
      teamId: string;
      op: { kind: string; id: string };
    };
    expect(sent).toMatchObject({ teamId: FOX, op: { kind: 'add', text: 'Gelb' } });
    // Ältere Version kommt verspätet: ändert nichts.
    teamNotes({ teamId: FOX, version: 1, items: [] });
    expect(screen.getByText('Gelb')).toBeTruthy();
    act(() => {
      ack?.({
        ok: true,
        state: {
          teamId: FOX,
          version: 3,
          items: [
            { id: nid(1), text: 'Rot', used: false, byPlayerId: 'p2' },
            { id: sent.op.id, text: 'Gelb', used: false, byPlayerId: ME },
          ],
        },
      });
    });
    await waitFor(() => {
      expect(within(screen.getByRole('list', { name: 'Teamliste' })).getAllByRole('listitem')).toHaveLength(
        2,
      );
    });
  });

  test('a rejected team op is rolled back with a message', async () => {
    const user = userEvent.setup();
    const { connect, teamNotes } = renderPlayer((event) =>
      event === CLIENT_EVENTS.teamNotes ? { ok: false, error: 'NOTES_LOCKED' } : undefined,
    );
    await connect(state(THINKING, { listMode: 'team_only' }));
    teamNotes({ teamId: FOX, version: 1, items: [] });
    await user.type(
      await screen.findByRole('textbox', { name: 'In die Teamliste schreiben' }),
      'Gelb{Enter}',
    );
    await waitFor(() => {
      expect(screen.queryByText('Gelb')).toBeNull();
    });
    expect(await screen.findByText(/gesperrt/u)).toBeTruthy();
  });

  test('enter adds a private note, pasting lines adds many, focus stays in the field', async () => {
    const user = userEvent.setup();
    const { connect } = renderPlayer();
    await connect(state(THINKING, { listMode: 'private_only' }));
    const input = await screen.findByRole('textbox', { name: 'Neue Antwort notieren' });
    await user.click(input);
    await user.keyboard('Rot{Enter}');
    expect((input as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(input);
    await user.paste('Blau\nGelb\n\nBlau');
    const list = screen.getByRole('list', { name: 'Meine Liste' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('Rot'),
      expect.stringContaining('Blau'),
      expect.stringContaining('Gelb'),
    ]);
  });

  test('note input keeps text and focus while broadcasts arrive', async () => {
    const user = userEvent.setup();
    const { connect, push } = renderPlayer();
    await connect(state(THINKING, { listMode: 'private_only' }));
    const input = await screen.findByRole('textbox', { name: 'Neue Antwort notieren' });
    await user.click(input);
    await user.keyboard('Gr');
    push(state([...THINKING, [{ type: 'thinking.done', done: true }, 'p2']], { listMode: 'private_only' }));
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Neue Antwort notieren' }).value).toBe('Gr');
    expect(document.activeElement).toBe(input);
  });

  test('lists are read-only when locked, ticking stays possible', async () => {
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rot', text: 'Rot', used: false }] }),
    );
    const { connect } = renderPlayer();
    await connect(state(BIDDING, { listMode: 'private_only' }));
    expect(await screen.findByText('Rot')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Neue Antwort notieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rot löschen' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Rot als verwendet markieren' })).toBeTruthy();
  });
});

describe('proving', () => {
  const PROVING: Step[] = [
    ...BIDDING,
    [{ type: 'bid.place', amount: 3 }, 'p1'],
    [{ type: 'bid.pass' }, 'p2'],
  ];

  test('own side: progress, strike slots, submit from the list and typed, pending list', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rot', text: 'Rot', used: false }] }),
    );
    const { connect, commands, push } = renderPlayer();
    await connect(state(PROVING, { listMode: 'private_only' }));
    const panel = await screen.findByRole('region', { name: 'Beweis' });
    expect(within(panel).getByRole('img', { name: '0 von 3 richtig' })).toBeTruthy();
    expect(within(panel).getByRole('list', { name: '0 von 3 Kreuzen' }).children).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Rot einreichen' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'proof.submit', text: 'Rot', noteItemId: 'n-rot' });
    });
    await user.type(screen.getByRole('textbox', { name: 'Begriff einreichen' }), 'Lila{Enter}');
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'proof.submit', text: 'Lila' });
    });

    push(
      state(
        [
          ...PROVING,
          [{ type: 'proof.submit', text: 'Rot', noteItemId: 'n-rot' }, 'p1'],
          [{ type: 'proof.submit', text: 'Lila' }, 'p1'],
        ],
        { listMode: 'private_only' },
      ),
    );
    const pending = screen.getByRole('list', { name: 'Wartet auf die Regie' });
    expect(
      within(pending)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([expect.stringContaining('Rot'), expect.stringContaining('Lila')]);
  });

  test('a typed term that is already pending is not sent again and the field clears', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(state([...PROVING, [{ type: 'proof.submit', text: 'Rot' }, 'p1']]));
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Begriff einreichen' });
    await user.type(input, '  rot {Enter}');
    expect(await screen.findByText('Dieser Begriff wartet bereits auf eine Wertung.')).toBeTruthy();
    expect(input.value).toBe('');
    expect(commands().filter((c) => c.type === 'proof.submit')).toEqual([]);
  });

  test('the duplicate check matches the server: a variant of a pending term is still sent', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(state([...PROVING, [{ type: 'proof.submit', text: 'Müller' }, 'p1']]));
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Begriff einreichen' });
    await user.type(input, 'Mueller{Enter}');
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'proof.submit', text: 'Mueller' });
    });
  });

  test('server rejects a duplicate as ALREADY_PENDING: the field clears as well', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer((event) =>
      event === CLIENT_EVENTS.command ? { ok: false, error: 'ALREADY_PENDING' } : undefined,
    );
    await connect(state(PROVING));
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Begriff einreichen' });
    await user.type(input, 'Blau{Enter}');
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'proof.submit', text: 'Blau' });
    });
    await waitFor(() => {
      expect(input.value).toBe('');
    });
  });

  test('any other rejection keeps the typed term', async () => {
    const user = userEvent.setup();
    const { connect } = renderPlayer((event) =>
      event === CLIENT_EVENTS.command ? { ok: false, error: 'INVALID_TRANSITION' } : undefined,
    );
    await connect(state(PROVING));
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Begriff einreichen' });
    await user.type(input, 'Blau{Enter}');
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).not.toBe('');
    });
    expect(input.value).toBe('Blau');
  });

  test('judged: ring and strike slots update; last verdict is shown', async () => {
    const { connect } = renderPlayer();
    const s = state([
      ...PROVING,
      { type: 'proof.record', text: 'Rot', answerId: 'a1' },
      { type: 'proof.record', text: 'Pink', verdict: 'wrong' },
    ]);
    await connect(s);
    const panel = await screen.findByRole('region', { name: 'Beweis' });
    expect(within(panel).getByRole('img', { name: '1 von 3 richtig' })).toBeTruthy();
    expect(within(panel).getByRole('list', { name: '1 von 3 Kreuzen' })).toBeTruthy();
    expect(within(panel).getByText(/Falsch/u).textContent).toContain('Pink');
  });

  test('other side proving: read-only progress, no submit controls', async () => {
    const { connect } = renderPlayer();
    const s = state([
      { type: 'team.create', team: { id: FOX, name: 'Füchse', color: 'coral' } },
      { type: 'team.create', team: { id: OWL, name: 'Eulen', color: 'azure' } },
      { type: 'team.assign', playerId: 'p1', teamId: OWL },
      { type: 'team.assign', playerId: 'p2', teamId: FOX },
      ...START,
      { type: 'thinking.end' },
      [{ type: 'bid.place', amount: 2 }, 'p2'],
      [{ type: 'bid.pass' }, 'p1'],
    ]);
    await connect(s);
    const panel = await screen.findByRole('region', { name: 'Beweis' });
    expect(within(panel).getByText('Füchse beweisen ihr Gebot.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Begriff einreichen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /einreichen$/u })).toBeNull();
  });
});

describe('lobby, standings and results', () => {
  test('lobby: choose a team and get ready', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(state(SETUP));
    await user.click(await screen.findByRole('radio', { name: /Eulen/u }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'player.chooseTeam', teamId: OWL });
    });
    await user.click(screen.getByRole('button', { name: 'Ich bin bereit' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'player.ready', ready: true });
    });
  });

  test('lobby: when the host assigns teams there is nothing to tap, only the hint', async () => {
    const { connect, commands } = renderPlayer();
    await connect(state(SETUP.slice(0, 2), { teamSelection: 'host' }));
    expect(await screen.findByText('Die Regie teilt die Teams ein.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(commands()).toEqual([]);
  });

  test('standings rank sides with shared ranks and mark the own side', async () => {
    const { connect } = renderPlayer();
    // Kein Beweis: beide Seiten 0 Punkte → geteilter Platz 1.
    const s = state(
      [
        ...BIDDING,
        [{ type: 'bid.place', amount: 1 }, 'p1'],
        [{ type: 'bid.pass' }, 'p2'],
        { type: 'proof.end', result: 'failure' },
        { type: 'standings.show' },
      ],
      { failurePoints: 'none' },
    );
    await connect(s);
    const list = await screen.findByRole('list', { name: 'Zwischenstand' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^1.*Füchse/u),
      expect.stringMatching(/^1.*Eulen/u),
    ]);
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');
  });

  test('results show the own place', async () => {
    const { connect } = renderPlayer();
    const s = state(
      [
        ...BIDDING,
        [{ type: 'bid.place', amount: 1 }, 'p1'],
        [{ type: 'bid.pass' }, 'p2'],
        { type: 'proof.record', text: 'Rot', answerId: 'a1' },
        { type: 'game.end' },
      ],
      { rounds: 1 },
    );
    await connect(s);
    expect(await screen.findByText('Platz 1 von 2')).toBeTruthy();
    expect(screen.getByText('Ihr habt gewonnen!')).toBeTruthy();
  });

  test('leaving the room deletes the local notes', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rot', text: 'Rot', used: false }] }),
    );
    const { connect, router, calls } = renderPlayer();
    await connect(state(THINKING, { listMode: 'private_only' }));
    expect(await screen.findByText('Rot')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Raum verlassen' }));
    await user.click(await screen.findByRole('button', { name: 'Verlassen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/play/r1/leave')).toBe(true);
    expect(sessionStorage.getItem('bidrix.notes.r1')).toBeNull();
  });

  test('kicked status shows the left-room page and clears notes', async () => {
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rot', text: 'Rot', used: false }] }),
    );
    const { connect, sock } = renderPlayer();
    await connect(state(THINKING));
    act(() => {
      sock.fire(SERVER_EVENTS.kicked);
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Du wurdest aus dem Raum entfernt.');
    expect(sessionStorage.getItem('bidrix.notes.r1')).toBeNull();
  });

  test('without a player session the page sends the user to join', async () => {
    stubFetch({ 'GET /api/play/r1/me': err(401, 'UNAUTHORIZED') });
    const router = createMemoryRouter(routes, { initialEntries: ['/play/r1'] });
    render(
      <Providers client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SocketFactoryProvider factory={() => new FakeSocket()}>
          <RouterProvider router={router} />
        </SocketFactoryProvider>
      </Providers>,
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/join');
    });
  });
});
