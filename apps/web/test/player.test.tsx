import { CLIENT_EVENTS, SERVER_EVENTS } from '@bidrix/shared';
import type { PlayerView, PublicPlayer } from '@bidrix/game-engine';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, test } from 'vitest';
import { Providers } from '../src/app/providers.tsx';
import { routes } from '../src/app/router.tsx';
import { SocketFactoryProvider } from '../src/lib/socket-context.tsx';
import { FakeSocket } from './fake-socket.ts';
import { err, stubFetch } from './render.tsx';

const ME = 'p-me';
const OTHER = 'p-other';

function player(id: string, name: string, patch: Partial<PublicPlayer> = {}): PublicPlayer {
  return {
    id,
    name,
    avatarSeed: id,
    score: 0,
    ready: false,
    thinkingDone: false,
    sittingOut: false,
    isActive: false,
    ...patch,
  };
}

function makeView(patch: Partial<PlayerView> = {}, me: Partial<PlayerView['me']> = {}): PlayerView {
  return {
    gameId: 'g1',
    version: 1,
    phase: 'lobby',
    pausedFrom: null,
    config: { mode: 'classic', rounds: 3, showAnswerCount: true, answerSeconds: 30, thinkingSeconds: 60 },
    roundNumber: null,
    roundRepeat: 0,
    totalRounds: 3,
    tiebreak: false,
    question: null,
    slots: null,
    revealed: [],
    players: [player(ME, 'Mia'), player(OTHER, 'Otto')],
    activePlayerId: null,
    timer: null,
    lastAttempt: null,
    roundEndReason: null,
    results: null,
    ...patch,
    me: { playerId: ME, canAnswer: false, notesEditable: false, ...me },
  };
}

const QUESTION = {
  prompt: 'Nenne Hauptstädte in Europa',
  category: 'Geografie',
  description: null,
  hints: [],
  source: null,
  asOf: null,
  ordered: false,
  answerCount: 3,
  mediaRef: null,
};

function roundView(patch: Partial<PlayerView> = {}, me: Partial<PlayerView['me']> = {}): PlayerView {
  return makeView(
    {
      phase: 'thinking',
      roundNumber: 1,
      question: QUESTION,
      slots: [
        { index: 0, rank: null, revealed: { answerId: 'a1', text: 'Paris', byPlayerId: OTHER, points: 1 } },
        { index: 1, rank: null, revealed: null },
        { index: 2, rank: null, revealed: null },
      ],
      ...patch,
    },
    me,
  );
}

function answeringView(version: number, meActive: boolean): PlayerView {
  return roundView(
    {
      version,
      phase: 'answering',
      activePlayerId: meActive ? ME : OTHER,
      players: [player(ME, 'Mia', { isActive: meActive }), player(OTHER, 'Otto', { isActive: !meActive })],
      timer: {
        kind: 'answer',
        durationMs: 30_000,
        deadlineAt: null,
        remainingMs: 30_000 - version * 1000,
        running: false,
        expired: false,
      },
    },
    { canAnswer: meActive },
  );
}

const ME_RESPONSE = {
  participant: { id: ME, name: 'Mia', avatarSeed: ME },
  roomId: 'r1',
  roomName: 'Spieleabend',
};

function renderPlayer() {
  const calls = stubFetch({
    'GET /api/play/r1/me': [200, ME_RESPONSE],
    'POST /api/play/r1/leave': [204, null],
  });
  const sock = new FakeSocket();
  sock.reply = (event) => {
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
  // Drahtformat wie vom Server: eine für alle Spieler gleiche Ansicht, die eigene ID nur beim Verbinden.
  let named = false;
  const push = (view: PlayerView) => {
    const { me, ...pub } = view;
    const wire = {
      ...pub,
      answeringPlayerId: me.canAnswer ? me.playerId : null,
      notesEditable: me.notesEditable,
    };
    act(() => {
      sock.fire(SERVER_EVENTS.state, {
        view: wire,
        serverNow: Date.now(),
        events: [],
        ...(named ? {} : { playerId: me.playerId }),
      });
    });
    named = true;
  };
  const connect = async (view: PlayerView) => {
    await waitFor(() => {
      expect(sock.handlers.size).toBeGreaterThan(0);
    });
    act(() => {
      sock.fire('connect');
    });
    push(view);
  };
  const commands = () =>
    sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);
  return { sock, router, calls, push, connect, commands };
}

describe('player view', () => {
  test('answer bar only for the active player', async () => {
    const { connect, push } = renderPlayer();
    await connect(answeringView(5, false));
    expect(await screen.findByText(/Otto ist dran/u)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Deine Antwort' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Passen' })).toBeNull();

    push(answeringView(6, true));
    expect(screen.getAllByText('Du bist dran').length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: 'Deine Antwort' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Passen' })).toBeTruthy();
  });

  test('typing survives a broadcast', async () => {
    const user = userEvent.setup();
    const { connect, push } = renderPlayer();
    await connect(answeringView(5, true));
    const input = await screen.findByRole('textbox', { name: 'Deine Antwort' });
    await user.click(input);
    await user.keyboard('Berl');
    push(answeringView(6, true));
    push(answeringView(7, true));
    const again = screen.getByRole('textbox', { name: 'Deine Antwort' });
    expect(again).toBe(input);
    expect((again as HTMLInputElement).value).toBe('Berl');
    expect(document.activeElement).toBe(again);
  });

  test('note input keeps its text and focus while broadcasts arrive', async () => {
    const user = userEvent.setup();
    const { connect, push } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    const input = await screen.findByRole('textbox', { name: 'Neue Antwort notieren' });
    await user.click(input);
    await user.keyboard('Wi');
    push(
      roundView(
        { version: 4, players: [player(ME, 'Mia'), player(OTHER, 'Otto', { thinkingDone: true })] },
        { notesEditable: true },
      ),
    );
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Neue Antwort notieren' }).value).toBe('Wi');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Neue Antwort notieren' }));
  });

  test('enter adds a note, pasting lines adds many, focus stays in the field', async () => {
    const user = userEvent.setup();
    const { connect } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    const input = await screen.findByRole('textbox', { name: 'Neue Antwort notieren' });
    await user.click(input);
    await user.keyboard('Berlin{Enter}');
    expect((input as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(input);
    await user.paste('Rom\nWien\n\nRom\nMadrid');
    const list = screen.getByRole('list', { name: 'Deine Liste' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('Berlin'),
      expect.stringContaining('Rom'),
      expect.stringContaining('Wien'),
      expect.stringContaining('Madrid'),
    ]);
    expect(document.activeElement).toBe(input);
  });

  test('notes can be reordered with the keyboard', async () => {
    const user = userEvent.setup();
    const { connect } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    const input = await screen.findByRole('textbox', { name: 'Neue Antwort notieren' });
    await user.click(input);
    await user.paste('Rom\nWien');
    await user.click(screen.getByRole('button', { name: 'Wien nach oben' }));
    const list = screen.getByRole('list', { name: 'Deine Liste' });
    expect(within(list).getAllByRole('listitem')[0]?.textContent).toContain('Wien');
  });

  test('tapping a note prefills the answer with its note id', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rom', text: 'Rom', used: false }] }),
    );
    const { connect, commands } = renderPlayer();
    await connect(answeringView(5, true));
    await user.click(await screen.findByRole('button', { name: 'Rom als Antwort übernehmen' }));
    const input = screen.getByRole('textbox', { name: 'Deine Antwort' });
    expect((input as HTMLInputElement).value).toBe('Rom');
    await user.click(screen.getByRole('button', { name: 'Abgeben' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'answer.submit', text: 'Rom', noteItemId: 'n-rom' });
    });
  });

  test('typed answers are submitted without a note id', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(answeringView(5, true));
    const input = await screen.findByRole('textbox', { name: 'Deine Antwort' });
    await user.type(input, 'Oslo{Enter}');
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'answer.submit', text: 'Oslo', noteItemId: null });
    });
  });

  test('notes are read-only when locked', async () => {
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rom', text: 'Rom', used: false }] }),
    );
    const { connect } = renderPlayer();
    await connect(roundView({ version: 3, phase: 'thinking_done' }, { notesEditable: false }));
    expect(await screen.findByText('Rom')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Neue Antwort notieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rom löschen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rom bearbeiten' })).toBeNull();
    expect(screen.getByText(/Liste ist gesperrt/u)).toBeTruthy();
    // Abhaken bleibt möglich.
    expect(screen.getByRole('checkbox', { name: 'Rom als verwendet markieren' })).toBeTruthy();
  });

  test('leaving the room deletes the local notes', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rom', text: 'Rom', used: false }] }),
    );
    const { connect, router, calls } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    expect(await screen.findByText('Rom')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Raum verlassen' }));
    await user.click(await screen.findByRole('button', { name: 'Verlassen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/play/r1/leave')).toBe(true);
    expect(sessionStorage.getItem('bidrix.notes.r1')).toBeNull();
  });

  test('being removed from the room deletes the local notes', async () => {
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rom', text: 'Rom', used: false }] }),
    );
    const { connect, sock } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    expect(await screen.findByText('Rom')).toBeTruthy();
    act(() => {
      sock.fire(SERVER_EVENTS.kicked);
    });
    await screen.findByRole('alert');
    expect(sessionStorage.getItem('bidrix.notes.r1')).toBeNull();
  });

  test('a repeated round starts with a fresh list', async () => {
    sessionStorage.setItem(
      'bidrix.notes.r1',
      JSON.stringify({ scope: 'g1:1', items: [{ id: 'n-rom', text: 'Rom', used: true }] }),
    );
    const { connect, push } = renderPlayer();
    await connect(roundView({ version: 9, phase: 'round_resolution', roundRepeat: 0 }));
    expect(await screen.findByText('Rom')).toBeTruthy();
    // round.repeat: dieselbe Runde (roundNumber bleibt 1) beginnt neu, der Server hat die Liste geleert.
    push(roundView({ version: 11, phase: 'round_intro', roundRepeat: 1 }, { notesEditable: true }));
    await waitFor(() => {
      expect(screen.queryByText('Rom')).toBeNull();
    });
    const stored = JSON.parse(sessionStorage.getItem('bidrix.notes.r1') ?? '{}') as { items?: unknown[] };
    expect(stored.items).toEqual([]);
  });

  test('ready toggle in the lobby sends player.ready', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(makeView());
    await user.click(await screen.findByRole('button', { name: 'Ich bin bereit' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'player.ready', ready: true });
    });
  });

  test('done button during thinking sends thinking.done', async () => {
    const user = userEvent.setup();
    const { connect, commands } = renderPlayer();
    await connect(roundView({ version: 3 }, { notesEditable: true }));
    await user.click(await screen.findByRole('button', { name: 'Fertig' }));
    await waitFor(() => {
      expect(commands()).toContainEqual({ type: 'thinking.done', done: true });
    });
  });

  test('kicked status shows the left-room page', async () => {
    const { connect, sock } = renderPlayer();
    await connect(makeView());
    act(() => {
      sock.fire(SERVER_EVENTS.kicked);
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Du wurdest aus dem Raum entfernt.');
    expect(screen.getByRole('link', { name: 'Zum Start' })).toBeTruthy();
  });

  test('results show own placement', async () => {
    const { connect } = renderPlayer();
    await connect(
      makeView({
        phase: 'finished',
        results: {
          winners: [OTHER],
          ranking: [
            {
              playerId: OTHER,
              name: 'Otto',
              avatarSeed: OTHER,
              score: 5,
              place: 1,
              correct: 5,
              wrong: 0,
              successRate: 1,
              perRound: [5],
              adjustments: 0,
            },
            {
              playerId: ME,
              name: 'Mia',
              avatarSeed: ME,
              score: 3,
              place: 2,
              correct: 3,
              wrong: 1,
              successRate: 0.75,
              perRound: [3],
              adjustments: 0,
            },
          ],
        },
      }),
    );
    expect(await screen.findByText('Platz 2 von 2')).toBeTruthy();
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
