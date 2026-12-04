import { CLIENT_EVENTS, SERVER_EVENTS } from '@bidrix/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { FakeSocket } from './fake-socket.ts';
import { hostView } from './game-fixtures.ts';
import { INSTANCE, renderApp, stubFetch } from './render.tsx';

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

function openRoom(players: string[], extra: Parameters<typeof stubFetch>[0] = {}) {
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
  const push = async (names = players) => {
    await screen.findByRole('heading', { name: 'Spieleabend' });
    act(() => {
      sock.fire('connect');
      sock.fire(SERVER_EVENTS.state, { view: hostView(names), serverNow: 0 });
    });
  };
  return { ...app, sock, calls, push };
}

const commandsOf = (sock: FakeSocket) =>
  sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);

describe('host dashboard and lobby', () => {
  test('create room dialog validates config with the shared schema', async () => {
    const user = userEvent.setup();
    const calls = stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, ME],
      'GET /api/rooms': [200, { rooms: [] }],
      'GET /api/question-sets?status=published': [200, SETS],
      'POST /api/rooms': [201, { room: ROOM }],
    });
    const { router } = renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    const d = within(dialog);
    await user.type(d.getByLabelText('Raumname'), 'Spieleabend');
    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    const min = d.getByLabelText('Mindestens Spieler');
    await user.clear(min);
    await user.type(min, '9');
    const max = d.getByLabelText('Höchstens Spieler');
    await user.clear(max);
    await user.type(max, '3');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    expect(min.getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.clear(min);
    await user.type(min, '2');
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/app/rooms/${ROOM.id}`);
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/rooms');
    expect(post?.body).toMatchObject({
      name: 'Spieleabend',
      questionSetId: SETS.sets[0]?.id,
      config: { minPlayers: 2, maxPlayers: 3 },
    });
  });

  test('create room dialog selects, orders and shuffles questions', async () => {
    const user = userEvent.setup();
    const setId = SETS.sets[0]?.id ?? '';
    const calls = stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, ME],
      'GET /api/rooms': [200, { rooms: [] }],
      'GET /api/question-sets?status=published': [200, SETS],
      [`GET /api/question-sets/${setId}/published-questions`]: [
        200,
        {
          versionNo: 1,
          questions: [
            { id: 'qa', prompt: 'Grundfarben', category: 'Kunst', answerCount: 3 },
            { id: 'qb', prompt: 'Planeten', category: 'Astronomie', answerCount: 8 },
            { id: 'qc', prompt: 'Kontinente', category: 'Geografie', answerCount: 7 },
          ],
        },
      ],
      'POST /api/rooms': [201, { room: ROOM }],
    });
    renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    await user.type(d.getByLabelText('Raumname'), 'Quiz');
    await user.click(d.getByRole('button', { name: /^Fragen/u }));
    const list = await d.findByRole('group', { name: 'Fragen' });
    const box = (name: string) => within(list).getByRole('checkbox', { name: new RegExp(name, 'u') });
    expect(box('Grundfarben')).toHaveProperty('checked', true);
    expect(within(list).getByText('3 von 3 gewählt')).toBeTruthy();

    // Abwählen per Tastatur; mit 5 Runden reichen 2 Fragen nicht.
    box('Grundfarben').focus();
    await user.keyboard(' ');
    expect(box('Grundfarben')).toHaveProperty('checked', false);
    expect(within(list).getByText('2 von 3 gewählt')).toBeTruthy();
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    expect(within(list).getByRole('alert').textContent).toContain('5');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(d.getByRole('button', { name: /Spielregeln/u }));
    const rounds = d.getByLabelText('Runden');
    await user.clear(rounds);
    await user.type(rounds, '2');
    expect(within(list).queryByRole('alert')).toBeNull();

    // „Kontinente“ vor „Planeten“ schieben, dann mischen.
    await user.click(within(list).getByRole('button', { name: '„Kontinente“ nach oben' }));
    const order = () =>
      within(list)
        .getAllByRole('checkbox')
        .map((c) => (c as HTMLInputElement).value);
    expect(order()).toEqual(['qc', 'qb', 'qa']);
    expect(within(list).getByRole('button', { name: '„Kontinente“ nach oben' })).toHaveProperty(
      'disabled',
      true,
    );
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

  test('keeping every question in set order sends no explicit selection', async () => {
    const user = userEvent.setup();
    const setId = SETS.sets[0]?.id ?? '';
    const calls = stubFetch({
      'GET /api/instance': [200, INSTANCE],
      'GET /api/auth/me': [200, ME],
      'GET /api/rooms': [200, { rooms: [] }],
      'GET /api/question-sets?status=published': [200, SETS],
      [`GET /api/question-sets/${setId}/published-questions`]: [
        200,
        {
          versionNo: 1,
          questions: [
            { id: 'qa', prompt: 'Grundfarben', category: 'Kunst', answerCount: 3 },
            { id: 'qb', prompt: 'Planeten', category: 'Astronomie', answerCount: 8 },
          ],
        },
      ],
      'POST /api/rooms': [201, { room: ROOM }],
    });
    renderApp('/app');
    await user.click((await screen.findAllByRole('button', { name: 'Raum erstellen' }))[0] as HTMLElement);
    const d = within(await screen.findByRole('dialog'));
    await user.type(d.getByLabelText('Raumname'), 'Quiz');
    await user.click(d.getByRole('button', { name: /^Fragen/u }));
    const list = await d.findByRole('group', { name: 'Fragen' });
    await user.click(within(list).getByRole('button', { name: 'Keine' }));
    expect(within(list).getByText('0 von 2 gewählt')).toBeTruthy();
    await user.click(within(list).getByRole('button', { name: 'Alle' }));
    expect(within(list).getByText('2 von 2 gewählt')).toBeTruthy();
    await user.click(d.getByRole('button', { name: 'Raum öffnen' }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true);
    });
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/rooms');
    expect(post?.body).toMatchObject({ config: { questionIds: null, shuffleQuestions: false } });
  });

  test('lobby shows code, qr and links', async () => {
    const { push } = openRoom(['Anna', 'Ben']);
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
    const { push, calls } = openRoom(['Anna', 'Ben']);
    await push();
    const group = await screen.findByRole('group', { name: 'Präsentation (OBS)' });
    await user.click(within(group).getByRole('button', { name: 'Erneuern' }));
    expect(await screen.findByDisplayValue(/\/display\/disp-token-NEW$/u)).toBeTruthy();
    expect(calls.find((c) => c.url.endsWith('/links/rotate'))?.body).toEqual({ kind: 'display' });
  });

  test('start is disabled below min players with reason', async () => {
    const { push } = openRoom(['Anna']);
    await push(['Anna']);
    const start = await screen.findByRole('button', { name: 'Spiel starten' });
    expect(start.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Mindestens 2 Spieler nötig – gerade 1.')).toBeTruthy();
  });

  test('start sends game.start with expectedVersion', async () => {
    const user = userEvent.setup();
    const { push, sock } = openRoom(['Anna', 'Ben']);
    await push();
    await user.click(await screen.findByRole('button', { name: 'Spiel starten' }));
    await waitFor(() => {
      expect(commandsOf(sock)).toContainEqual(
        expect.objectContaining({ type: 'game.start', expectedVersion: 2 }),
      );
    });
  });

  test('remove player asks for confirmation then sends player.remove', async () => {
    const user = userEvent.setup();
    const { push, sock } = openRoom(['Anna', 'Ben']);
    await push();
    const row = await screen.findByRole('listitem', { name: /Ben/u });
    await user.click(within(row).getByRole('button', { name: 'Entfernen' }));
    expect(commandsOf(sock)).toHaveLength(0);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => {
      expect(commandsOf(sock)).toContainEqual(
        expect.objectContaining({ type: 'player.remove', playerId: 'p2' }),
      );
    });
  });

  test('keyboard reorder sends player.reorder', async () => {
    const user = userEvent.setup();
    const { push, sock } = openRoom(['Anna', 'Ben', 'Cem']);
    await push(['Anna', 'Ben', 'Cem']);
    const row = await screen.findByRole('listitem', { name: /Anna/u });
    row.focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => {
      expect(commandsOf(sock)).toContainEqual(
        expect.objectContaining({ type: 'player.reorder', order: ['p2', 'p1', 'p3'] }),
      );
    });
  });
});
