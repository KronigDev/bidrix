import type { PublicPlayer, PublicView, Slot } from '@bidrix/game-engine';
import { SERVER_EVENTS } from '@bidrix/shared';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Providers } from '../src/app/providers.tsx';
import { routes } from '../src/app/router.tsx';
import { cuesBetween } from '../src/features/stage/sound.ts';
import { parseStageOptions } from '../src/features/stage/stageOptions.ts';
import { SocketFactoryProvider } from '../src/lib/socket-context.tsx';
import { FakeSocket } from './fake-socket.ts';
import { stubFetch } from './render.tsx';
import { setMedia } from './setup.ts';

const TOKEN = 'display-token-0123456789';
const DISPLAY_INFO = {
  roomId: 'r1',
  roomName: 'Spieleabend',
  code: 'ABC2DE',
  joinUrl: 'http://bidrix.lan/join/ABC2DE',
};

function player(id: string, name: string, score = 0, extra: Partial<PublicPlayer> = {}): PublicPlayer {
  return {
    id,
    name,
    avatarSeed: id,
    score,
    ready: true,
    thinkingDone: false,
    sittingOut: false,
    isActive: false,
    ...extra,
  };
}

function slot(index: number, text: string | null, byPlayerId: string | null = 'p1'): Slot {
  return {
    index,
    rank: null,
    revealed: text === null ? null : { answerId: `a${String(index)}`, text, byPlayerId, points: 1 },
  };
}

function makeView(patch: Partial<PublicView> = {}): PublicView {
  const slots = patch.slots ?? [slot(0, 'Paris'), slot(1, null), slot(2, 'Berlin'), slot(3, null)];
  return {
    gameId: 'g1',
    version: 1,
    phase: 'answering',
    pausedFrom: null,
    config: { mode: 'classic', rounds: 5, showAnswerCount: true, answerSeconds: 30, thinkingSeconds: 60 },
    roundNumber: 2,
    roundRepeat: 0,
    totalRounds: 5,
    tiebreak: false,
    question: {
      prompt: 'Nenne Hauptstädte in Europa',
      category: 'Geografie',
      description: null,
      hints: [],
      source: null,
      asOf: null,
      ordered: false,
      answerCount: 4,
      mediaRef: null,
    },
    slots,
    revealed: slots.flatMap((s) => (s.revealed ? [s.revealed] : [])),
    players: [player('p1', 'Mia', 12, { isActive: true }), player('p2', 'Jonas', 7)],
    activePlayerId: 'p1',
    timer: {
      kind: 'answer',
      durationMs: 30_000,
      deadlineAt: null,
      remainingMs: 21_000,
      running: false,
      expired: false,
    },
    lastAttempt: null,
    roundEndReason: null,
    results: null,
    ...patch,
  };
}

function renderStage(path: string) {
  const sock = new FakeSocket();
  const handshakes: unknown[] = [];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const utils = render(
    <Providers client={client}>
      <SocketFactoryProvider
        factory={(opts) => {
          handshakes.push(opts.auth);
          return sock;
        }}
      >
        <RouterProvider router={router} />
      </SocketFactoryProvider>
    </Providers>,
  );
  const push = (view: PublicView) => {
    act(() => {
      sock.fire('connect');
      sock.fire(SERVER_EVENTS.state, { view, serverNow: Date.now() });
    });
  };
  return { ...utils, sock, push, handshakes };
}

function stubDisplay() {
  return stubFetch({ [`GET /api/display/${TOKEN}`]: [200, DISPLAY_INFO] });
}

afterEach(() => {
  document.documentElement.style.removeProperty('background-color');
  document.body.style.removeProperty('background-color');
});

describe('stage options', () => {
  test('stage options parse', () => {
    const o = parseStageOptions('?transparent=1&hide=players,timer&sound=1&scale=0.9');
    expect(o.transparent).toBe(true);
    expect([...o.hide].sort()).toEqual(['players', 'timer']);
    expect(o.sound).toBe(true);
    expect(o.scale).toBe(0.9);
  });

  test('defaults, unknown elements and out-of-range scale', () => {
    expect(parseStageOptions('')).toEqual({ transparent: false, hide: new Set(), sound: false, scale: 1 });
    const o = parseStageOptions('?hide=question,%20branding,nope,scores&scale=9&transparent=0');
    expect([...o.hide].sort()).toEqual(['branding', 'question', 'scores']);
    expect(o.scale).toBe(1.5);
    expect(o.transparent).toBe(false);
    expect(parseStageOptions('?scale=abc').scale).toBe(1);
  });
});

describe('presentation stage', () => {
  test('connects as display and scales a 16:9 canvas', async () => {
    stubDisplay();
    const { push, handshakes } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    expect(handshakes).toEqual([{ kind: 'display', token: TOKEN }]);
    const canvas = await screen.findByTestId('stage-canvas');
    expect(canvas.style.width).toBe('1920px');
    expect(canvas.style.height).toBe('1080px');
    expect(canvas.style.transform).toContain('scale(');
  });

  test('transparent mode sets a transparent background', async () => {
    stubDisplay();
    const { push, unmount } = renderStage(`/display/${TOKEN}?transparent=1`);
    push(makeView());
    const root = await screen.findByTestId('stage-root');
    expect(root.dataset.transparent).toBe('true');
    expect(document.documentElement.style.backgroundColor).toBe('transparent');
    expect(document.body.style.backgroundColor).toBe('transparent');
    // Die Tafel selbst bleibt deckend.
    expect(screen.getByTestId('stage-board').className).toContain('bg-board');
    unmount();
    expect(document.documentElement.style.backgroundColor).toBe('');
  });

  test('without transparent mode the page keeps its surround', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    const root = await screen.findByTestId('stage-root');
    expect(root.dataset.transparent).toBe('false');
    expect(document.documentElement.style.backgroundColor).toBe('');
  });

  test('slots show only revealed texts', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    // Selbst wenn ein Payload fremde Felder trüge, rendert die Bühne nur aufgedeckte Lösungen.
    const leaky = { ...makeView(), answers: [{ text: 'Geheimstadt' }] } as PublicView;
    push(leaky);
    const list = await screen.findByRole('list', { name: 'Antworten' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]?.textContent).toContain('Paris');
    expect(items[1]?.textContent).toContain('Antwort 2, verdeckt');
    expect(items[2]?.textContent).toContain('Berlin');
    expect(items[3]?.textContent).toContain('Antwort 4, verdeckt');
    expect(document.body.textContent).not.toContain('Geheimstadt');
  });

  test('without an answer count the revealed answers are listed without open slots', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    const v = makeView();
    push({ ...v, slots: null, question: v.question && { ...v.question, answerCount: null } });
    const list = await screen.findByRole('list', { name: 'Antworten' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([expect.stringContaining('Paris') as unknown, expect.stringContaining('Berlin') as unknown]);
  });

  test('shows question, timer, players, scores and branding by default', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    expect(await screen.findByText('Nenne Hauptstädte in Europa')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toContain('0:21');
    expect(screen.getByRole('list', { name: 'Spieler' }).textContent).toContain('Mia');
    expect(screen.getByTestId('score-p1').textContent).toContain('12');
    expect(screen.getByTestId('stage-branding')).toBeTruthy();
    expect(await screen.findByText('Spieleabend')).toBeTruthy();
  });

  test('hidden elements are not rendered', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}?hide=players,timer,question,branding,scores`);
    push(makeView());
    await screen.findByRole('list', { name: 'Antworten' });
    expect(screen.queryByText('Nenne Hauptstädte in Europa')).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Spieler' })).toBeNull();
    expect(screen.queryByTestId('score-p1')).toBeNull();
    expect(screen.queryByTestId('stage-branding')).toBeNull();
  });

  test('scores can be hidden while players stay visible', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}?hide=scores`);
    push(makeView());
    expect((await screen.findByRole('list', { name: 'Spieler' })).textContent).toContain('Mia');
    expect(screen.queryByTestId('score-p1')).toBeNull();
  });

  test('the active player is announced', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    const rows = within(await screen.findByRole('list', { name: 'Spieler' })).getAllByRole('listitem');
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');
    expect(rows[0]?.textContent).toContain('ist dran');
    expect(rows[1]?.getAttribute('aria-current')).toBeNull();
  });

  test('lobby shows how to join with code, address and QR code', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView({ phase: 'lobby', question: null, slots: null, revealed: [], activePlayerId: null }));
    const code = await screen.findByLabelText('Raumcode ABC2DE');
    expect(code.textContent).toContain('ABC2DE');
    expect(screen.getByText('bidrix.lan/join/ABC2DE')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR-Code zum Beitreten' }).getAttribute('src')).toBe(
      `/api/display/${TOKEN}/qr.svg`,
    );
    expect(screen.getByRole('list', { name: 'Spieler' }).textContent).toContain('Jonas');
  });

  test('the join code can be hidden for public streams', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}?hide=join`);
    push(makeView({ phase: 'lobby', question: null, slots: null, revealed: [], activePlayerId: null }));
    expect(await screen.findByRole('list', { name: 'Spieler' })).toBeTruthy();
    expect(screen.queryByLabelText('Raumcode ABC2DE')).toBeNull();
    expect(screen.queryByRole('img', { name: 'QR-Code zum Beitreten' })).toBeNull();
  });

  test('standings and winner come from the public results', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    const row = (playerId: string, name: string, score: number, place: number) => ({
      playerId,
      name,
      avatarSeed: playerId,
      score,
      place,
      correct: 0,
      wrong: 0,
      successRate: 0,
      perRound: [score],
      adjustments: 0,
    });
    const results = { ranking: [row('p1', 'Mia', 12, 1), row('p2', 'Jonas', 7, 2)], winners: ['p1'] };
    push(makeView({ phase: 'standings', results, version: 2 }));
    expect(await screen.findByRole('heading', { name: 'Zwischenstand' })).toBeTruthy();
    push(makeView({ phase: 'finished', results, question: null, slots: null, version: 3 }));
    expect(await screen.findByRole('heading', { name: 'Mia gewinnt' })).toBeTruthy();
  });

  test('paused games keep the board and show a pause plate', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView({ phase: 'paused', pausedFrom: 'answering' }));
    expect(await screen.findByText('Pause')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Antworten' })).toBeTruthy();
  });

  test('an invalid link says so', async () => {
    stubFetch({});
    renderStage(`/display/${TOKEN}`);
    expect(await screen.findByText('Dieser Link ist ungültig oder der Raum ist geschlossen.')).toBeTruthy();
  });
});

describe('stage motion', () => {
  async function revealSecondSlot(): Promise<HTMLElement> {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    await screen.findByRole('list', { name: 'Antworten' });
    push(
      makeView({
        version: 2,
        slots: [slot(0, 'Paris'), slot(1, 'Rom'), slot(2, 'Berlin'), slot(3, null)],
      }),
    );
    return screen.findByTestId('plate-1');
  }

  test('a newly revealed slot flips its plate', async () => {
    const plate = await revealSecondSlot();
    expect(plate.dataset.reveal).toBe('flip');
  });

  test('reduced motion disables movement', async () => {
    setMedia('(prefers-reduced-motion: reduce)', true);
    const plate = await revealSecondSlot();
    expect(plate.dataset.reveal).toBe('fade');
    expect(plate.style.transform).not.toMatch(/rotate|translate/u);
    expect(screen.getByTestId('stage-root').dataset.motion).toBe('reduced');
  });

  test('plates revealed before the stage loaded do not flip', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    const plate = await screen.findByTestId('plate-0');
    expect(plate.dataset.reveal).toBe('none');
  });
});

class FakeAudio {
  static created = 0;
  static tones = 0;
  currentTime = 0;
  state = 'running';
  destination = {};
  constructor() {
    FakeAudio.created++;
  }
  #param() {
    return {
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
  }
  #node() {
    return { connect: (n: unknown) => n, disconnect: vi.fn() };
  }
  createOscillator() {
    return {
      ...this.#node(),
      type: 'sine',
      frequency: this.#param(),
      start: () => {
        FakeAudio.tones++;
      },
      stop: vi.fn(),
    };
  }
  createGain() {
    return { ...this.#node(), gain: this.#param() };
  }
  createBiquadFilter() {
    return { ...this.#node(), type: 'lowpass', frequency: this.#param() };
  }
  resume() {
    return Promise.resolve();
  }
  suspend() {
    return Promise.resolve();
  }
}

describe('stage sound', () => {
  test('sound stays off until enabled by a click', async () => {
    FakeAudio.created = 0;
    FakeAudio.tones = 0;
    vi.stubGlobal('AudioContext', FakeAudio);
    stubDisplay();
    const user = userEvent.setup();
    const { push } = renderStage(`/display/${TOKEN}?sound=1`);
    push(makeView());
    const enable = await screen.findByRole('button', { name: 'Ton aktivieren' });
    push(
      makeView({ version: 2, slots: [slot(0, 'Paris'), slot(1, 'Rom'), slot(2, 'Berlin'), slot(3, null)] }),
    );
    expect(FakeAudio.created).toBe(0);
    await user.click(enable);
    expect(FakeAudio.created).toBe(1);
    push(
      makeView({ version: 3, slots: [slot(0, 'Paris'), slot(1, 'Rom'), slot(2, 'Berlin'), slot(3, 'Wien')] }),
    );
    await waitFor(() => {
      expect(FakeAudio.tones).toBeGreaterThan(0);
    });
    expect(screen.getByRole('button', { name: 'Ton aus' })).toBeTruthy();
  });

  test('without the sound option the display offers no sound at all', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(makeView());
    await screen.findByRole('list', { name: 'Antworten' });
    expect(screen.queryByRole('button', { name: 'Ton aktivieren' })).toBeNull();
  });

  test('cues follow public state changes only', () => {
    const a = makeView();
    expect(cuesBetween(null, a)).toEqual([]);
    expect(cuesBetween(a, { ...a, version: 2 })).toEqual([]);
    const more = makeView({ slots: [slot(0, 'Paris'), slot(1, 'Rom'), slot(2, 'Berlin'), slot(3, null)] });
    expect(cuesBetween(a, more)).toEqual(['reveal']);
    const wrong = makeView({
      lastAttempt: { playerId: 'p1', verdict: 'wrong', text: null, answerText: null },
    });
    expect(cuesBetween(a, wrong)).toEqual(['wrong']);
    expect(cuesBetween(a, makeView({ activePlayerId: 'p2' }))).toEqual(['turn']);
    expect(cuesBetween(a, makeView({ phase: 'finished' }))).toEqual(['winner']);
    expect(cuesBetween(a, { ...a, gameId: 'g2' })).toEqual([]);
  });
});

describe('spectator view', () => {
  test('connects as spectator and renders without a scaled canvas', async () => {
    stubFetch({ [`GET /api/spectate/${TOKEN}`]: [200, { roomId: 'r1', roomName: 'Spieleabend' }] });
    const { push, handshakes } = renderStage(`/watch/${TOKEN}`);
    push(makeView());
    expect(await screen.findByText('Spieleabend')).toBeTruthy();
    expect(handshakes).toEqual([{ kind: 'spectator', token: TOKEN }]);
    expect(screen.queryByTestId('stage-canvas')).toBeNull();
    expect(screen.getByRole('list', { name: 'Antworten' })).toBeTruthy();
    // Zuschauer dürfen Ton jederzeit selbst einschalten.
    expect(screen.getByRole('button', { name: 'Ton aktivieren' })).toBeTruthy();
  });

  test('spectators see no join code in the lobby', async () => {
    stubFetch({ [`GET /api/spectate/${TOKEN}`]: [200, { roomId: 'r1', roomName: 'Spieleabend' }] });
    const { push } = renderStage(`/watch/${TOKEN}`);
    push(makeView({ phase: 'lobby', question: null, slots: null, revealed: [], activePlayerId: null }));
    expect(await screen.findByRole('list', { name: 'Spieler' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'QR-Code zum Beitreten' })).toBeNull();
  });
});
