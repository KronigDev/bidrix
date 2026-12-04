import { CLIENT_EVENTS, DEFAULT_GAME_CONFIG, SERVER_EVENTS } from '@bidrix/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { FakeSocket } from './fake-socket.ts';
import { autoFillTeams } from '../src/features/host/autoFill.ts';
import { guest, hostView, T1, T2, TEAMS, type Step } from './game-fixtures.ts';
import { err, INSTANCE, renderApp, stubFetch } from './render.tsx';

const ME = { user: { id: 'u1', username: 'anna', role: 'moderator', mustChangePassword: false } };
const ROOM = {
  id: '11111111-1111-4111-8111-111111111111',
  code: 'ABC234',
  name: 'Spieleabend',
  status: 'open',
  locked: false,
  hasPin: false,
  spectatorsEnabled: true,
  questionSetId: 's1',
  spectatorToken: 'spec-token-1',
  displayToken: 'disp-token-1',
  joinUrl: 'http://localhost:8080/join/ABC234',
  createdAt: '2026-12-03T20:00:00.000Z',
};
const SETS = {
  sets: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Farben',
      status: 'published',
      questionCount: 2,
      latestVersion: 1,
      category: 'Allgemein',
    },
  ],
};

type Lobby = { players?: string[]; steps?: Step[]; config?: Parameters<typeof hostView>[2] };

function openRoom(lobby: Lobby = {}, extra: Parameters<typeof stubFetch>[0] = {}) {
  const { players = ['Anna', 'Ben'], steps = TEAMS, config = {} } = lobby;
  const sock = new FakeSocket();
  sock.reply = (event) => (event === CLIENT_EVENTS.command ? { ok: true, version: 99 } : undefined);
  const calls = stubFetch({
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, ME],
    [`GET /api/rooms/${ROOM.id}`]: [200, { room: ROOM, game: null }],
    'GET /api/question-sets?status=published': [200, SETS],
    [`POST /api/rooms/${ROOM.id}/links/rotate`]: [200, { token: 'disp-token-NEW' }],
    ...extra,
  });
  const app = renderApp(`/app/rooms/${ROOM.id}`, () => sock);
  const push = async () => {
    await screen.findByRole('heading', { name: 'Spieleabend' });
    act(() => {
      sock.fire('connect');
      sock.fire(SERVER_EVENTS.state, { view: hostView(players, steps, config), serverNow: 0 });
    });
  };
  return { ...app, sock, calls, push };
}

const commandsOf = (sock: FakeSocket) =>
  sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);

describe('create room', () => {
  const base = {
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, ME],
    'GET /api/rooms': [200, { rooms: [] }],
    'GET /api/question-sets?status=published': [200, SETS],
    'POST /api/rooms': [201, { room: ROOM }],
  } satisfies Parameters<typeof stubFetch>[0];

  async function openDialog() {
    const user = userEvent.setup();
    const calls = stubFetch(base);
    const app = renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    await user.type(d.getByLabelText('Raumname'), 'Spieleabend');
    return { user, calls, d, router: app.router };
  }

  test('a new room starts with the instance game defaults', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      ...base,
      'GET /api/game-defaults': [
        200,
        { config: { ...DEFAULT_GAME_CONFIG, teamMode: 'solo', maxStrikes: 2, rounds: 1 } },
      ],
    });
    renderApp('/app');
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/game-defaults')).toBe(true);
    });
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    expect(
      within(d.getByRole('radiogroup', { name: 'Spielweise' })).getByRole('radio', { name: /Einzeln/u }),
    ).toHaveProperty('checked', true);
    await user.type(d.getByLabelText('Raumname'), 'Spieleabend');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST' && c.url === '/api/rooms')?.body).toMatchObject({
        config: { teamMode: 'solo', maxStrikes: 2, rounds: 1 },
      });
    });
  });

  /** Hält `/api/game-defaults` zurück, bis `release()` aufgerufen wird. */
  function delayDefaults(config: Partial<typeof DEFAULT_GAME_CONFIG>) {
    const calls = stubFetch({
      ...base,
      'GET /api/game-defaults': [200, { config: { ...DEFAULT_GAME_CONFIG, ...config } }],
    });
    const inner = globalThis.fetch;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url === '/api/game-defaults' ? gate.then(() => inner(url, init)) : inner(url, init),
    );
    return { calls, release };
  }

  test('defaults arriving while the dialog is open apply to an untouched form', async () => {
    const user = userEvent.setup();
    const { calls, release } = delayDefaults({ teamMode: 'solo', maxStrikes: 2 });
    renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    const mode = d.getByRole('radiogroup', { name: 'Spielweise' });
    expect(within(mode).getByRole('radio', { name: /Teams/u })).toHaveProperty('checked', true);
    release();
    await waitFor(() => {
      expect(within(mode).getByRole('radio', { name: /Einzeln/u })).toHaveProperty('checked', true);
    });
    await user.type(d.getByLabelText('Raumname'), 'Spieleabend');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST' && c.url === '/api/rooms')?.body).toMatchObject({
        config: { teamMode: 'solo', maxStrikes: 2 },
      });
    });
  });

  test('late defaults never overwrite rules the host already changed', async () => {
    const user = userEvent.setup();
    const { calls, release } = delayDefaults({ teamMode: 'teams', maxStrikes: 2 });
    renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    const mode = d.getByRole('radiogroup', { name: 'Spielweise' });
    await user.click(within(mode).getByRole('radio', { name: /Einzeln/u }));
    release();
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/game-defaults')).toBe(true);
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(mode).getByRole('radio', { name: /Einzeln/u })).toHaveProperty('checked', true);
    await user.type(d.getByLabelText('Raumname'), 'Spieleabend');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST' && c.url === '/api/rooms')?.body).toMatchObject({
        config: { teamMode: 'solo', maxStrikes: 3 },
      });
    });
  });

  test('switching between teams and solo shows the matching fields', async () => {
    const { user, calls, d, router } = await openDialog();
    const mode = d.getByRole('radiogroup', { name: 'Spielweise' });
    expect(within(mode).getByRole('radio', { name: /Teams/u })).toHaveProperty('checked', true);
    expect(d.getByLabelText<HTMLInputElement>('Name Team 1').value).toBe('Team 1');
    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    expect(d.getByLabelText('Teamwahl')).toBeTruthy();
    expect(d.getByLabelText('Antwortlisten')).toBeTruthy();

    await user.click(within(mode).getByRole('radio', { name: /Einzeln/u }));
    expect(d.queryByLabelText('Name Team 1')).toBeNull();
    expect(d.queryByLabelText('Teamwahl')).toBeNull();
    expect(d.queryByLabelText('Antwortlisten')).toBeNull();
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/app/rooms/${ROOM.id}`);
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/rooms');
    expect(post?.body).toMatchObject({ name: 'Spieleabend', config: { teamMode: 'solo' } });
    expect(post?.body).not.toHaveProperty('teamNames');
  });

  test('team mode sends the team names', async () => {
    const { user, calls, d } = await openDialog();
    const first = d.getByLabelText('Name Team 1');
    await user.clear(first);
    await user.type(first, 'Füchse');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true);
    });
    expect(calls.find((c) => c.url === '/api/rooms' && c.method === 'POST')?.body).toMatchObject({
      config: { teamMode: 'teams' },
      teamNames: ['Füchse', 'Team 2'],
    });
  });

  test('rule variants explain themselves', async () => {
    const { user, d } = await openDialog();
    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    for (const group of ['Ablauf & Zeiten', 'Bieten', 'Beweis', 'Wertung', 'Listen', 'Spieler'])
      expect(d.getByRole('group', { name: group })).toBeTruthy();
    const failure = d.getByLabelText('Punkte bei Misserfolg');
    const hint = () => document.getElementById(failure.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(hint()).toMatch(/Teams.*volle Gebot/u);
    await user.selectOptions(failure, 'bidder_minus');
    expect(hint()).toMatch(/verliert.*Gebot/u);
    const opener = d.getByLabelText('Wer eröffnet');
    await user.selectOptions(opener, 'lowest_score');
    expect(document.getElementById(opener.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /wenigsten Punkte/u,
    );
  });

  test('invalid rules block the request and open the rules', async () => {
    const { user, calls, d } = await openDialog();
    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    const thinking = d.getByLabelText('Überlegungszeit (Sekunden)');
    await user.clear(thinking);
    await user.type(thinking, '10');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    expect(thinking.getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  test('create room dialog selects, orders and shuffles questions', async () => {
    const user = userEvent.setup();
    const setId = SETS.sets[0]?.id ?? '';
    const calls = stubFetch({
      ...base,
      [`GET /api/question-sets/${setId}/published-questions`]: [
        200,
        {
          versionNo: 1,
          questions: [
            { id: 'qa', prompt: 'Grundfarben', category: 'Kunst', answerCount: 3 },
            { id: 'qb', prompt: 'Planeten', category: 'Astronomie', answerCount: 8 },
            { id: 'qc', prompt: 'Kontinente', category: 'Geografie', answerCount: 7 },
            { id: 'qd', prompt: 'Ozeane', category: 'Geografie', answerCount: 5 },
          ],
        },
      ],
    });
    renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    await user.type(d.getByLabelText('Raumname'), 'Quiz');
    await user.click(d.getByRole('button', { name: /^Fragen/u }));
    const list = await d.findByRole('group', { name: 'Fragen' });
    const box = (name: string) => within(list).getByRole('checkbox', { name: new RegExp(name, 'u') });
    expect(within(list).getByText('4 von 4 gewählt')).toBeTruthy();

    // Abwählen per Tastatur; mit 3 Runden (Standard) reichen 2 Fragen nicht.
    box('Grundfarben').focus();
    await user.keyboard(' ');
    box('Ozeane').focus();
    await user.keyboard(' ');
    expect(within(list).getByText('2 von 4 gewählt')).toBeTruthy();
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    expect(within(list).getByRole('alert').textContent).toContain('3');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    const rounds = d.getByLabelText('Runden');
    await user.clear(rounds);
    await user.type(rounds, '2');
    expect(within(list).queryByRole('alert')).toBeNull();

    await user.click(within(list).getByRole('button', { name: '„Kontinente“ nach oben' }));
    await user.click(d.getByRole('switch', { name: 'Fragen mischen' }));
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true);
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/rooms');
    expect(post?.body).toMatchObject({
      config: { rounds: 2, questionIds: ['qc', 'qb'], shuffleQuestions: true },
    });
  });
});

describe('lobby', () => {
  test('shows code, qr and links', async () => {
    const { push } = openRoom();
    await push();
    expect(await screen.findByText('ABC234')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR-Code zum Beitreten' }).getAttribute('src')).toBe(
      `/api/rooms/${ROOM.id}/qr.svg`,
    );
    expect(screen.getByDisplayValue(/\/display\/disp-token-1$/u)).toBeTruthy();
    expect(screen.getByDisplayValue(/\/watch\/spec-token-1$/u)).toBeTruthy();
  });

  test('rotate display link updates the shown link', async () => {
    const user = userEvent.setup();
    const { push, calls } = openRoom();
    await push();
    const group = await screen.findByRole('group', { name: 'Präsentation (OBS)' });
    await user.click(within(group).getByRole('button', { name: 'Erneuern' }));
    expect(await screen.findByDisplayValue(/\/display\/disp-token-NEW$/u)).toBeTruthy();
    expect(calls.find((c) => c.url.endsWith('/links/rotate'))?.body).toEqual({ kind: 'display' });
  });

  test('team board shows teams with members and the unassigned players', async () => {
    const { push } = openRoom({
      players: ['Anna', 'Ben', 'Cem'],
      steps: [...TEAMS, { type: 'team.assign', playerId: 'p1', teamId: T1 }],
    });
    await push();
    const team1 = await screen.findByRole('region', { name: /^Team 1/u });
    expect(within(team1).getByText('Anna')).toBeTruthy();
    const team2 = screen.getByRole('region', { name: /^Team 2/u });
    expect(within(team2).getByText(/mündlich/u)).toBeTruthy();
    const waiting = screen.getByRole('region', { name: /Ohne Team/u });
    expect(within(waiting).getByText('Ben')).toBeTruthy();
    expect(within(waiting).getByText('Cem')).toBeTruthy();
  });

  test('start is disabled with a reason when fewer than two teams exist', async () => {
    const { push } = openRoom({ steps: [TEAMS[0] as Step] });
    await push();
    const start = await screen.findByRole('button', { name: 'Spiel starten' });
    expect(start.hasAttribute('disabled')).toBe(true);
    const reason = document.getElementById(start.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toMatch(/mindestens zwei Teams/u);
  });

  test('empty teams do not block the start but get a hint', async () => {
    const { push } = openRoom({ players: [] });
    await push();
    const start = await screen.findByRole('button', { name: 'Spiel starten' });
    expect(start.hasAttribute('disabled')).toBe(false);
    expect(screen.getByText(/Leere Teams spielt ihr mündlich/u)).toBeTruthy();
  });

  test('solo needs two players, guests count', async () => {
    const solo = { steps: [], config: { teamMode: 'solo' as const } };
    const { push } = openRoom({ ...solo, players: ['Anna'] });
    await push();
    const start = await screen.findByRole('button', { name: 'Spiel starten' });
    expect(start.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/mindestens zwei Spieler/u)).toBeTruthy();
    expect(screen.queryByRole('region', { name: /^Team 1/u })).toBeNull();
  });

  test('solo with a guest player can start', async () => {
    const { push } = openRoom({
      players: ['Anna'],
      steps: [guest('g1', 'Opa Kurt')],
      config: { teamMode: 'solo' },
    });
    await push();
    const start = await screen.findByRole('button', { name: 'Spiel starten' });
    expect(start.hasAttribute('disabled')).toBe(false);
    expect(screen.getByText('Opa Kurt')).toBeTruthy();
    expect(screen.getAllByText('Gast').length).toBeGreaterThan(0);
  });

  test('start sends game.start with expectedVersion', async () => {
    const user = userEvent.setup();
    const { push, sock } = openRoom();
    await push();
    await user.click(await screen.findByRole('button', { name: 'Spiel starten' }));
    await waitFor(() => {
      expect(commandsOf(sock)).toContainEqual(
        expect.objectContaining({ type: 'game.start', expectedVersion: 4 }),
      );
    });
  });

  test('assigns a player to a team with the keyboard', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/participants/p1`;
    const { push, calls } = openRoom({}, { [`PATCH ${url}`]: [200, { version: 5 }] });
    await push();
    const trigger = await screen.findByRole('button', { name: 'Aktionen für Anna' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Zu Team verschieben')).toBeTruthy();
    const target = within(menu).getByRole('menuitemradio', { name: /^Team 2/u });
    for (let i = 0; i < 8 && document.activeElement !== target; i++) await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(target);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.url === url)?.body).toEqual({ teamId: T2 });
    });
    // Die Karte zieht in die neue Spalte; der Fokus folgt ihr auf den Menüknopf.
    const team2 = screen.getByRole('region', { name: /^Team 2/u });
    await waitFor(() => {
      expect(document.activeElement).toBe(within(team2).getByRole('button', { name: 'Aktionen für Anna' }));
    });
  });

  test('a full team is disabled in the move menu with a reason', async () => {
    const user = userEvent.setup();
    const names = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'Zoe'];
    const assign: Step[] = names
      .slice(0, 8)
      .map((_, i) => ({ type: 'team.assign', playerId: `p${String(i + 1)}`, teamId: T1 }));
    const { push } = openRoom({ players: names, steps: [...TEAMS, ...assign] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Aktionen für Zoe' }));
    const menu = await screen.findByRole('menu');
    const team1 = within(menu).getByRole('menuitemradio', { name: /Team 1/u });
    expect(team1.getAttribute('aria-disabled')).toBe('true');
    expect(team1.textContent).toContain('Team voll');
    expect(
      within(menu)
        .getByRole('menuitemradio', { name: /Team 2/u })
        .getAttribute('aria-disabled'),
    ).toBeNull();
  });

  test('remove player asks for confirmation then sends player.remove', async () => {
    const user = userEvent.setup();
    const { push, sock } = openRoom();
    await push();
    await user.click(await screen.findByRole('button', { name: 'Aktionen für Ben' }));
    await user.click(await screen.findByRole('menuitem', { name: /Entfernen/u }));
    expect(commandsOf(sock)).toHaveLength(0);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => {
      expect(commandsOf(sock)).toContainEqual(
        expect.objectContaining({ type: 'player.remove', playerId: 'p2' }),
      );
    });
  });

  test('adds a team with an unused colour', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/teams`;
    const { push, calls } = openRoom({}, { [`POST ${url}`]: [201, { version: 5, team: { id: 'x' } }] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Team hinzufügen' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST' && c.url === url)?.body).toEqual({
        name: 'Team 3',
        color: 'lime',
      });
    });
  });

  test('edits a team name and colour from the team colours only', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/teams/${T1}`;
    const { push, calls } = openRoom({}, { [`PATCH ${url}`]: [200, { version: 5 }] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Team 1 bearbeiten' }));
    const dialog = await screen.findByRole('dialog');
    const colours = within(dialog).getByRole('radiogroup', { name: 'Teamfarbe' });
    expect(within(colours).getAllByRole('radio')).toHaveLength(8);
    // Die Farbe von Team 2 ist vergeben.
    expect(within(colours).getByRole('radio', { name: /Azur/u })).toHaveProperty('disabled', true);
    await user.click(within(colours).getByRole('radio', { name: /Petrol/u }));
    const name = within(dialog).getByLabelText('Teamname');
    await user.clear(name);
    await user.type(name, 'Füchse');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.url === url)?.body).toEqual({
        name: 'Füchse',
        color: 'teal',
      });
    });
  });

  test('deletes a team after confirmation', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/teams/${T2}`;
    const { push, calls } = openRoom({}, { [`DELETE ${url}`]: [200, { version: 5 }] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Team 2 löschen' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === url)).toBe(true);
    });
  });

  test('after deleting a team the focus moves to the neighbouring team', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/teams/${T2}`;
    const { push, calls, sock } = openRoom({}, { [`DELETE ${url}`]: [200, { version: 5 }] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Team 2 löschen' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE' && c.url === url)).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    // Der Server sendet den Zustand ohne Team 2 (höhere Version).
    act(() => {
      sock.fire(SERVER_EVENTS.state, {
        view: hostView(['Anna', 'Ben'], [...TEAMS, { type: 'team.remove', teamId: T2 }]),
        serverNow: 0,
      });
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Team 1' }));
    });
  });

  test('adds a guest player without a device to a team', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/participants`;
    const { push, calls } = openRoom(
      {},
      {
        [`POST ${url}`]: [201, { version: 5, participant: { id: 'g9', name: 'Opa Kurt' } }],
        [`PATCH ${url}/g9`]: [200, { version: 6 }],
      },
    );
    await push();
    const form = await screen.findByRole('form', { name: 'Gast ohne Gerät' });
    await user.type(within(form).getByLabelText('Name'), 'Opa Kurt');
    await user.selectOptions(within(form).getByLabelText('Team'), T2);
    await user.click(within(form).getByRole('button', { name: 'Hinzufügen' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.url === `${url}/g9`)?.body).toEqual({ teamId: T2 });
    });
    expect(calls.find((c) => c.method === 'POST' && c.url === url)?.body).toEqual({ name: 'Opa Kurt' });
  });

  test('a failed assignment keeps the new guest and says so', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/participants`;
    const { push } = openRoom(
      {},
      {
        [`POST ${url}`]: [201, { version: 5, participant: { id: 'g9', name: 'Opa Kurt' } }],
        [`PATCH ${url}/g9`]: err(409, 'TEAM_LIMIT'),
      },
    );
    await push();
    const form = await screen.findByRole('form', { name: 'Gast ohne Gerät' });
    const name = within(form).getByLabelText('Name');
    await user.type(name, 'Opa Kurt');
    await user.selectOptions(within(form).getByLabelText('Team'), T2);
    await user.click(within(form).getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByText(/Opa Kurt ist dabei, aber noch ohne Team/u)).toBeTruthy();
    expect((name as HTMLInputElement).value).toBe('');
    expect(within(form).queryByRole('alert')).toBeNull();
  });

  test('a taken guest name shows the error at the field', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}/participants`;
    const { push } = openRoom({}, { [`POST ${url}`]: err(409, 'NAME_TAKEN') });
    await push();
    const form = await screen.findByRole('form', { name: 'Gast ohne Gerät' });
    await user.type(within(form).getByLabelText('Name'), 'Anna');
    await user.click(within(form).getByRole('button', { name: 'Hinzufügen' }));
    expect(await within(form).findByRole('alert')).toBeTruthy();
    expect(within(form).getByLabelText('Name').getAttribute('aria-invalid')).toBe('true');
  });

  test('auto-fill sends one PATCH per unassigned device player', async () => {
    const user = userEvent.setup();
    const p = (id: string) => `/api/rooms/${ROOM.id}/participants/${id}`;
    const ok: [number, unknown] = [200, { version: 9 }];
    const { push, calls } = openRoom(
      {
        players: ['Anna', 'Ben', 'Cem'],
        steps: [...TEAMS, guest('g1', 'Opa Kurt'), { type: 'team.assign', playerId: 'p1', teamId: T1 }],
      },
      { [`PATCH ${p('p2')}`]: ok, [`PATCH ${p('p3')}`]: ok },
    );
    await push();
    await user.click(await screen.findByRole('button', { name: 'Teams automatisch auffüllen' }));
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2);
    });
    const patches = calls.filter((c) => c.method === 'PATCH').map((c) => [c.url, c.body]);
    expect(patches).toEqual([
      [p('p2'), { teamId: T2 }],
      [p('p3'), { teamId: T1 }],
    ]);
  });

  test('auto-fill stops at a team limit and reports once', async () => {
    const user = userEvent.setup();
    const p = (id: string) => `/api/rooms/${ROOM.id}/participants/${id}`;
    const { push, calls } = openRoom(
      { players: ['Anna', 'Ben', 'Cem'] },
      { [`PATCH ${p('p1')}`]: [200, { version: 9 }], [`PATCH ${p('p2')}`]: err(409, 'TEAM_LIMIT') },
    );
    await push();
    await user.click(await screen.findByRole('button', { name: 'Teams automatisch auffüllen' }));
    expect(await screen.findByText(/1 von 3 zugeordnet/u)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.url)).toEqual([p('p1'), p('p2')]);
    // Eine Sammelmeldung mit Grund, keine einzelne Fehlermeldung je Spieler.
    expect(screen.getAllByText(/1 von 3 zugeordnet\. Die Grenze/u).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/^Die Grenze/u)).toHaveLength(0);
  });

  test('changing rules in the lobby patches the room config', async () => {
    const user = userEvent.setup();
    const url = `/api/rooms/${ROOM.id}`;
    const { push, calls } = openRoom({}, { [`PATCH ${url}`]: [200, { ok: true }] });
    await push();
    await user.click(await screen.findByRole('button', { name: 'Regeln ändern' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Einzeln/u }));
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH' && c.url === url)?.body).toMatchObject({
        config: { teamMode: 'solo', rounds: 3 },
      });
    });
  });
});

describe('autoFillTeams', () => {
  const view = (steps: Step[]) => hostView(['Anna', 'Ben', 'Cem', 'Dana', 'Eli'], [...TEAMS, ...steps]);

  test('spreads unassigned device players evenly, fewest members first', () => {
    const v = view([{ type: 'team.assign', playerId: 'p1', teamId: T1 }, guest('g1', 'Opa Kurt')]);
    expect(autoFillTeams(v.players, v.sides)).toEqual([
      { playerId: 'p2', teamId: T2 },
      { playerId: 'p3', teamId: T1 },
      { playerId: 'p4', teamId: T2 },
      { playerId: 'p5', teamId: T1 },
    ]);
  });

  test('evens out lopsided teams before alternating', () => {
    const v = view([
      { type: 'team.assign', playerId: 'p1', teamId: T1 },
      { type: 'team.assign', playerId: 'p2', teamId: T1 },
      { type: 'team.assign', playerId: 'p3', teamId: T1 },
    ]);
    expect(autoFillTeams(v.players, v.sides)).toEqual([
      { playerId: 'p4', teamId: T2 },
      { playerId: 'p5', teamId: T2 },
    ]);
  });

  test('skips full teams and returns nothing without teams', () => {
    const v = view([]);
    expect(autoFillTeams(v.players, [])).toEqual([]);
    const players = Array.from({ length: 8 }, (_, i) => ({
      ...(v.players[0] as (typeof v.players)[number]),
      id: `f${String(i)}`,
      sideId: T1,
    }));
    const all = autoFillTeams([...players, ...v.players], v.sides);
    expect(all).toHaveLength(5);
    expect(all.every((a) => a.teamId === T2)).toBe(true);
  });
});
