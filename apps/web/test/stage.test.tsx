import { projectPublic, type PublicView } from '@bidrix/game-engine';
import { SERVER_EVENTS, type GameConfig } from '@bidrix/shared';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Providers } from '../src/app/providers.tsx';
import { routes } from '../src/app/router.tsx';
import { wheelStep } from '../src/features/stage/RollingNumber.tsx';
import { cuesBetween } from '../src/features/stage/sound.ts';
import { parseStageOptions } from '../src/features/stage/stageOptions.ts';
import { SocketFactoryProvider } from '../src/lib/socket-context.tsx';
import { FakeSocket } from './fake-socket.ts';
import { gameState, T1, T2, TEAMS, type Step } from './game-fixtures.ts';
import { stubFetch } from './render.tsx';
import { setMedia } from './setup.ts';

const TOKEN = 'display-token-0123456789';
const DISPLAY_INFO = {
  roomId: 'r1',
  roomName: 'Spieleabend',
  code: 'ABC2DE',
  joinUrl: 'http://bidrix.lan/join/ABC2DE',
};
const PLAYERS = ['Mia', 'Cem', 'Otto', 'Lea'];

// Echte Engine-Zustände: zwei Teams, Team 1 eröffnet (rotate), Team 2 überbietet.
const assign: Step[] = [
  ...TEAMS,
  { type: 'team.assign', playerId: 'p1', teamId: T1 },
  { type: 'team.assign', playerId: 'p2', teamId: T1 },
  { type: 'team.assign', playerId: 'p3', teamId: T2 },
  { type: 'team.assign', playerId: 'p4', teamId: T2 },
];
const S = {
  lobby: assign,
  prep: [...assign, { type: 'game.start' }] as Step[],
  intro: [...assign, { type: 'game.start' }, { type: 'round.intro' }] as Step[],
  thinking: [
    ...assign,
    { type: 'game.start' },
    { type: 'round.intro' },
    { type: 'thinking.start' },
    [{ type: 'thinking.done', done: true }, 'p3'],
  ] as Step[],
};
const bidding: Step[] = [
  ...assign,
  { type: 'game.start' },
  { type: 'round.intro' },
  { type: 'thinking.start' },
  { type: 'thinking.end' },
  [{ type: 'bid.place', amount: 3 }, 'p1'],
  [{ type: 'bid.place', amount: 4 }, 'p3'],
];
const proving: Step[] = [
  ...bidding,
  [{ type: 'bid.pass' }, 'p1'],
  { type: 'proof.record', text: 'Rot', answerId: 'a1' },
  { type: 'proof.record', text: 'Türkis', verdict: 'wrong' },
];
const resolution: Step[] = [...proving, { type: 'proof.end', result: 'failure' }];

function view(steps: Step[], config: Partial<GameConfig> = {}, players = PLAYERS): PublicView {
  return projectPublic(gameState(players, steps, config));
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
  const push = (v: PublicView) => {
    act(() => {
      sock.fire('connect');
      sock.fire(SERVER_EVENTS.state, { view: v, serverNow: Date.now() });
    });
  };
  return { ...utils, sock, push, handshakes };
}

function stubDisplay() {
  return stubFetch({ [`GET /api/display/${TOKEN}`]: [200, DISPLAY_INFO] });
}

async function display(v: PublicView, query = '') {
  stubDisplay();
  const r = renderStage(`/display/${TOKEN}${query}`);
  r.push(v);
  await screen.findByTestId('stage-scene');
  return r;
}

const scene = () => screen.getByTestId('stage-scene');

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

describe('presentation scenes', () => {
  test('connects as display and scales a 16:9 canvas', async () => {
    const { handshakes } = await display(view(S.lobby));
    expect(handshakes).toEqual([{ kind: 'display', token: TOKEN }]);
    const canvas = screen.getByTestId('stage-canvas');
    expect(canvas.style.width).toBe('1920px');
    expect(canvas.style.height).toBe('1080px');
    expect(canvas.style.transform).toContain('scale(');
  });

  test('lobby: join code, address, QR and teams with members', async () => {
    await display(view(S.lobby));
    expect(scene().dataset.scene).toBe('lobby');
    expect((await screen.findByLabelText('Raumcode ABC2DE')).textContent).toContain('ABC2DE');
    expect(screen.getByText('bidrix.lan/join/ABC2DE')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'QR-Code zum Beitreten' }).getAttribute('src')).toBe(
      `/api/display/${TOKEN}/qr.svg`,
    );
    const teams = screen.getByRole('list', { name: 'Teams' });
    expect(teams.textContent).toContain('Team 1');
    expect(teams.textContent).toContain('Mia');
    expect(teams.textContent).toContain('Lea');
  });

  test('the join code can be hidden for public streams', async () => {
    await display(view(S.lobby), '?hide=join');
    expect(screen.queryByLabelText('Raumcode ABC2DE')).toBeNull();
    expect(screen.queryByRole('img', { name: 'QR-Code zum Beitreten' })).toBeNull();
  });

  test('round prep names the coming round, the question stays hidden', async () => {
    await display(view(S.prep));
    expect(scene().dataset.scene).toBe('prep');
    expect(scene().textContent).toContain('Runde 1 von 2');
    expect(screen.queryByText('Nenne die Farben des Regenbogens.')).toBeNull();
  });

  test('round intro shows category and question', async () => {
    await display(view(S.intro));
    expect(scene().dataset.scene).toBe('intro');
    expect(screen.getByRole('heading', { name: 'Nenne die Farben des Regenbogens.' })).toBeTruthy();
    expect(screen.getAllByText('Allgemeinwissen').length).toBeGreaterThan(0);
    expect(scene().textContent).toContain('6 Antworten gesucht');
  });

  test('thinking shows a countdown and which sides are done', async () => {
    await display(view(S.thinking));
    expect(scene().dataset.scene).toBe('thinking');
    expect(screen.getAllByRole('timer').length).toBeGreaterThan(0);
    const sides = within(screen.getByRole('list', { name: 'Teams' })).getAllByRole('listitem');
    expect(sides[0]?.textContent).not.toContain('fertig');
    expect(sides[1]?.textContent).toContain('fertig');
    expect(scene().textContent).toContain('1 von 2 Teams fertig');
  });

  test('bidding: huge current bid with its side, the turn and the ladder', async () => {
    await display(view(bidding));
    expect(scene().dataset.scene).toBe('bidding');
    const bid = screen.getByTestId('high-bid');
    expect(bid.textContent).toContain('4');
    expect(screen.getByTestId('high-side').textContent).toContain('Team 2');
    expect(scene().textContent).toContain('Am Zug: Team 1');
    // Bezeichnung zuerst und unbrechbar; gekürzt wird nur der Name (nach zwei Zeilen).
    const turnLabel = screen.getByText('Am Zug:');
    expect(turnLabel.className).toContain('whitespace-nowrap');
    expect(turnLabel.parentElement?.className).toContain('line-clamp-2');
    expect(scene().textContent).toContain('höchstens 6');
    const ladder = within(screen.getByRole('list', { name: 'Gebotsverlauf' })).getAllByRole('listitem');
    expect(ladder.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Team 2.*4/u) as unknown,
      expect.stringMatching(/Team 1.*3/u) as unknown,
    ]);
    const rail = within(screen.getByRole('list', { name: 'Teams' })).getAllByRole('listitem');
    expect(rail[0]?.getAttribute('aria-current')).toBe('true');
  });

  test('a pass and a timeout appear on the ladder', async () => {
    const s = gameState(PLAYERS, [...bidding, [{ type: 'bid.place', amount: 5 }, 'p1']], {});
    const v = projectPublic(s);
    const b = v.bidding;
    if (!b) throw new Error('bidding fehlt');
    const withTimeout: PublicView = {
      ...v,
      bidding: {
        ...b,
        history: [
          ...b.history,
          { sideId: T2, amount: null, source: 'host', playerId: null, at: 2, timeout: true },
        ],
      },
    };
    await display(withTimeout);
    const ladder = within(screen.getByRole('list', { name: 'Gebotsverlauf' })).getAllByRole('listitem');
    expect(ladder[0]?.textContent).toContain('Zeit abgelaufen');
    expect(ladder[1]?.textContent).toMatch(/Team 1.*5/u);
  });

  test('maxBid unlimited: the schema cap (1000) is not shown, big bids get a smaller figure', async () => {
    const steps: Step[] = [...bidding.slice(0, -2), [{ type: 'bid.place', amount: 128 }, 'p1']];
    const v = view(steps, { maxBid: 'unlimited' });
    expect(v.bidding?.maxBid).toBe(1000);
    await display(v);
    expect(scene().textContent).toContain('Nächstes Gebot ab 129');
    expect(scene().textContent).not.toContain('höchstens');
    expect(document.body.textContent).not.toContain('1000');
    expect(screen.getByTestId('high-bid-box').dataset.digits).toBe('3');
  });

  test('a host award is labelled on the ladder', async () => {
    const v = view(bidding);
    const b = v.bidding;
    if (!b) throw new Error('bidding fehlt');
    await display({
      ...v,
      bidding: {
        ...b,
        history: [
          ...b.history,
          { sideId: T1, amount: 5, source: 'host', playerId: null, at: 3, award: true },
        ],
      },
    });
    const ladder = within(screen.getByRole('list', { name: 'Gebotsverlauf' })).getAllByRole('listitem');
    expect(ladder[0]?.textContent).toMatch(/Team 1.*Zuschlag.*5/u);
    expect(ladder[1]?.textContent).not.toContain('Zuschlag');
  });

  test('without time limits bidding and proving show no clock', async () => {
    const { unmount } = await display(view(bidding, { bidSeconds: null }));
    expect(scene().dataset.scene).toBe('bidding');
    expect(screen.queryByRole('timer')).toBeNull();
    unmount();
    await display(view(proving, { proofSeconds: null }));
    expect(scene().dataset.scene).toBe('proving');
    expect(screen.queryByRole('timer')).toBeNull();
  });

  test('thinking without a time limit says so instead of a clock', async () => {
    await display(view(S.thinking, { thinkingSeconds: null }));
    expect(scene().dataset.scene).toBe('thinking');
    expect(screen.queryByRole('timer')).toBeNull();
    expect(scene().textContent).toContain('Ohne Zeitlimit');
  });

  test('before the opening bid the board says from where bidding starts', async () => {
    await display(view(bidding.slice(0, -2)));
    expect(screen.getByTestId('high-bid').dataset.empty).toBe('true');
    expect(scene().textContent).toContain('Eröffnung ab 1');
  });

  test('proving: ring correct / target, three strike slots, revealed answers', async () => {
    await display(view(proving));
    expect(scene().dataset.scene).toBe('proving');
    expect(screen.getByRole('img', { name: '1 von 4 richtig' })).toBeTruthy();
    const strikes = screen.getByRole('list', { name: '1 von 3 Kreuzen' });
    const slots = within(strikes).getAllByRole('listitem');
    expect(slots).toHaveLength(3);
    expect(slots.map((s) => s.dataset.state)).toEqual(['strike', 'open', 'open']);
    expect(scene().textContent).toContain('Noch 3');
    const answers = within(screen.getByRole('list', { name: 'Antworten' })).getAllByRole('listitem');
    expect(answers).toHaveLength(6);
    expect(answers[0]?.textContent).toContain('Rot');
    expect(answers[1]?.textContent).toContain('Antwort 2, verdeckt');
    // Falscher Text nur, weil die Projektion ihn liefert (showWrongAnswersPublicly).
    expect(screen.getByTestId('last-verdict').textContent).toContain('Türkis');
  });

  test('wrong texts appear only when the projection delivers them', async () => {
    await display(view(proving, { showWrongAnswersPublicly: false }));
    expect(screen.getByTestId('last-verdict').textContent).toContain('Falsch');
    expect(document.body.textContent).not.toContain('Türkis');
  });

  test('hidden answer count: no slots, no "x of N", no maximum bid', async () => {
    await display(view(bidding, { showAnswerCount: false }));
    expect(scene().textContent).not.toContain('höchstens');
    expect(scene().textContent).not.toContain('Antworten gesucht');
  });

  test('hidden answer count while proving lists only the revealed answers', async () => {
    await display(view(proving, { showAnswerCount: false }));
    const items = within(screen.getByRole('list', { name: 'Antworten' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([expect.stringContaining('Rot') as unknown]);
    expect(document.body.textContent).not.toMatch(/von 6/u);
  });

  test('hidden answer count: revealed plates carry no number tab', async () => {
    await display(view(proving, { showAnswerCount: false }));
    expect(screen.getByTestId('plate-0').textContent).toContain('Rot');
    expect(screen.queryAllByTestId('plate-tab')).toHaveLength(0);
  });

  test('a dense board (30 slots) takes the width: no rail, single-line plates without side dot', async () => {
    const v = view(proving);
    const slots = Array.from(
      { length: 30 },
      (_, index) => v.slots?.[index] ?? { index, rank: null, revealed: null },
    );
    await display({ ...v, slots });
    expect(screen.queryByRole('list', { name: 'Teams' })).toBeNull();
    expect(screen.getByTestId('stage-scene').querySelector('[data-layout="strip"]')).not.toBeNull();
    expect(scene().textContent).toContain('1 von 30 aufgedeckt');
    const plate = screen.getByTestId('plate-0');
    expect(within(plate).getByText('Rot').className).toContain('truncate');
    expect(screen.queryAllByTestId('plate-dot')).toHaveLength(0);
    // Das letzte Urteil steht in der Kopfzeile der Tafel.
    expect(screen.getByTestId('last-verdict').textContent).toContain('Türkis');
  });

  test('a board beyond the canvas capacity shows only revealed answers and counts the rest', async () => {
    const v = view(proving);
    const slots = Array.from(
      { length: 80 },
      (_, index) => v.slots?.[index] ?? { index, rank: null, revealed: null },
    );
    await display({ ...v, slots });
    const items = within(screen.getByRole('list', { name: 'Antworten' })).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(scene().textContent).toContain('1 von 80 aufgedeckt');
  });

  test('resolution: outcome and points awarded', async () => {
    await display(view(resolution));
    expect(scene().dataset.scene).toBe('resolution');
    const outcome = screen.getByTestId('outcome');
    expect(outcome.dataset.result).toBe('failure');
    expect(outcome.textContent).toContain('Gescheitert');
    expect(outcome.textContent).toContain('1 von 4');
    expect(outcome.textContent).toMatch(/Team 1\s*\+4/u);
  });

  test('standings and a shared win come from the public results', async () => {
    const { unmount } = await display(view([...resolution, { type: 'standings.show' }]));
    expect(scene().dataset.scene).toBe('standings');
    expect(screen.getByRole('heading', { name: 'Zwischenstand' })).toBeTruthy();
    const rows = within(screen.getByRole('list', { name: 'Zwischenstand' })).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('Team 1');
    unmount();
    await display(view([...assign, { type: 'game.start' }, { type: 'game.end' }]));
    expect(scene().dataset.scene).toBe('finished');
    expect(screen.getByRole('heading', { name: 'Geteilter Sieg' })).toBeTruthy();
    const final = within(screen.getByRole('list', { name: 'Endstand' })).getAllByRole('listitem');
    expect(final.map((r) => r.dataset.rank)).toEqual(['1', '1']);
  });

  test('a single winner is named', async () => {
    await display(view([...resolution, { type: 'game.end' }]));
    const title = screen.getByRole('heading', { name: 'Sieg: Team 1' });
    expect(within(title).getByText('Sieg:').className).toContain('whitespace-nowrap');
  });

  test('tiebreak and round repeat are labelled', async () => {
    const v = view(S.intro);
    const { push } = await display({ ...v, tiebreak: true });
    expect(screen.getByTestId('stage-round').textContent).toContain('Stechen');
    push({ ...v, version: v.version + 1, roundRepeat: 1 });
    await waitFor(() => {
      expect(screen.getByTestId('stage-round').textContent).toContain('Wiederholung');
    });
  });

  test('paused games keep the scene and show a pause plate', async () => {
    await display(view([...bidding, { type: 'game.pause' }]));
    expect(scene().dataset.scene).toBe('bidding');
    expect(screen.getByText('Pause')).toBeTruthy();
  });

  test('aborted games say so', async () => {
    await display(view([...S.intro, { type: 'game.abort' }]));
    expect(scene().dataset.scene).toBe('aborted');
  });

  test('hidden elements are not rendered', async () => {
    await display(view(bidding), '?hide=players,timer,question,branding,scores');
    expect(screen.queryByText('Nenne die Farben des Regenbogens.')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Teams' })).toBeNull();
    expect(screen.queryByTestId('stage-branding')).toBeNull();
  });

  test('an invalid link says so', async () => {
    stubFetch({});
    renderStage(`/display/${TOKEN}`);
    expect(await screen.findByText('Dieser Link ist ungültig oder der Raum ist geschlossen.')).toBeTruthy();
  });
});

describe('transparent mode', () => {
  test('?transparent=1 clears the page background but keeps the panels', async () => {
    const { unmount } = await display(view(bidding), '?transparent=1');
    const root = screen.getByTestId('stage-root');
    expect(root.dataset.transparent).toBe('true');
    expect(root.className).not.toMatch(/\bbg-/u);
    expect(document.documentElement.style.backgroundColor).toBe('transparent');
    expect(document.body.style.backgroundColor).toBe('transparent');
    const panels = document.querySelectorAll('.lx-stage-panel');
    expect(panels.length).toBeGreaterThan(2);
    unmount();
    expect(document.documentElement.style.backgroundColor).toBe('');
  });

  test('without the flag the page keeps its dark surround', async () => {
    await display(view(bidding));
    const root = screen.getByTestId('stage-root');
    expect(root.dataset.transparent).toBe('false');
    expect(root.className).toContain('bg-bg');
    expect(document.documentElement.style.backgroundColor).toBe('');
  });
});

describe('stage motion', () => {
  test('the bid number rolls with full motion', async () => {
    await display(view(bidding));
    expect(screen.getByTestId('high-bid').dataset.roll).toBe('on');
  });

  test('reduced motion: no number roll, reveals only fade', async () => {
    setMedia('(prefers-reduced-motion: reduce)', true);
    const { push } = await display(view(bidding));
    expect(screen.getByTestId('stage-root').dataset.motion).toBe('reduced');
    expect(screen.getByTestId('high-bid').dataset.roll).toBe('off');
    push(view(proving.slice(0, -2)));
    await screen.findByRole('list', { name: 'Antworten' });
    push(view(proving.slice(0, -1)));
    const plate = await screen.findByTestId('plate-0');
    expect(plate.dataset.reveal).toBe('fade');
    expect(plate.style.transform).not.toMatch(/rotate|translate/u);
  });

  test('a newly revealed answer flips; answers present at load stand still', async () => {
    const { push } = await display(view(proving.slice(0, -2)));
    push(view(proving.slice(0, -1)));
    expect((await screen.findByTestId('plate-0')).dataset.reveal).toBe('flip');
  });

  test('answers already revealed when the stage loads do not flip', async () => {
    await display(view(proving));
    expect(screen.getByTestId('plate-0').dataset.reveal).toBe('none');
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
    const user = userEvent.setup();
    const { push } = await display(view(bidding), '?sound=1');
    const enable = screen.getByRole('button', { name: 'Ton aktivieren' });
    push(view([...bidding, [{ type: 'bid.place', amount: 5 }, 'p1']]));
    expect(FakeAudio.created).toBe(0);
    await user.click(enable);
    expect(FakeAudio.created).toBe(1);
    push(
      view([...bidding, [{ type: 'bid.place', amount: 5 }, 'p1'], [{ type: 'bid.place', amount: 6 }, 'p3']]),
    );
    await waitFor(() => {
      expect(FakeAudio.tones).toBeGreaterThan(0);
    });
    expect(screen.getByRole('button', { name: 'Ton aus' })).toBeTruthy();
  });

  test('connection chip and sound toggle share the corner side by side', async () => {
    stubDisplay();
    renderStage(`/display/${TOKEN}?sound=1`);
    const corner = await screen.findByTestId('stage-corner');
    await waitFor(() => {
      expect(within(corner).getByRole('status')).toBeTruthy();
    });
    expect(within(corner).getByRole('button', { name: 'Ton aktivieren' })).toBeTruthy();
    expect(corner.className).toContain('flex');
  });

  test('without the sound option the display offers no sound at all', async () => {
    await display(view(bidding));
    expect(screen.queryByRole('button', { name: 'Ton aktivieren' })).toBeNull();
  });

  test('cues follow public state changes only', () => {
    const a = view(bidding);
    expect(cuesBetween(null, a)).toEqual([]);
    expect(cuesBetween(a, { ...a, version: a.version + 1 })).toEqual([]);
    expect(cuesBetween(a, view([...bidding, [{ type: 'bid.place', amount: 5 }, 'p1']]))).toEqual(['bid']);
    const p0 = view(proving.slice(0, -2));
    const p1 = view(proving.slice(0, -1));
    expect(cuesBetween(p0, p1)).toEqual(['reveal']);
    expect(cuesBetween(p1, view(proving))).toEqual(['wrong']);
    expect(cuesBetween(view(resolution), view([...resolution, { type: 'game.end' }]))).toEqual(['winner']);
    expect(cuesBetween(a, { ...a, gameId: 'g2' })).toEqual([]);
  });
});

describe('spectator view', () => {
  test('connects as spectator and renders without a scaled canvas', async () => {
    stubFetch({ [`GET /api/spectate/${TOKEN}`]: [200, { roomId: 'r1', roomName: 'Spieleabend' }] });
    const { push, handshakes } = renderStage(`/watch/${TOKEN}`);
    push(view(proving));
    expect(await screen.findByTestId('stage-scene')).toBeTruthy();
    expect(handshakes).toEqual([{ kind: 'spectator', token: TOKEN }]);
    expect(screen.queryByTestId('stage-canvas')).toBeNull();
    expect(screen.getByRole('list', { name: 'Antworten' })).toBeTruthy();
    expect(screen.getByRole('img', { name: '1 von 4 richtig' })).toBeTruthy();
    // Zuschauer dürfen Ton jederzeit selbst einschalten.
    expect(screen.getByRole('button', { name: 'Ton aktivieren' })).toBeTruthy();
  });

  test('a long board collapses unrevealed slots for spectators', async () => {
    stubFetch({ [`GET /api/spectate/${TOKEN}`]: [200, { roomId: 'r1', roomName: 'Spieleabend' }] });
    const { push } = renderStage(`/watch/${TOKEN}`);
    const v = view(proving);
    const slots = Array.from(
      { length: 60 },
      (_, index) => v.slots?.[index] ?? { index, rank: null, revealed: null },
    );
    push({ ...v, slots });
    const list = await screen.findByRole('list', { name: 'Antworten' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('plate-0').textContent).toContain('Rot');
    expect(screen.getByTestId('hidden-left').textContent).toBe('noch 59 Plätze verdeckt');
    expect(scene().textContent).toContain('1 von 60 aufgedeckt');
  });

  test('spectators see no join code in the lobby', async () => {
    stubFetch({ [`GET /api/spectate/${TOKEN}`]: [200, { roomId: 'r1', roomName: 'Spieleabend' }] });
    const { push } = renderStage(`/watch/${TOKEN}`);
    push(view(S.lobby));
    expect(await screen.findByRole('list', { name: 'Teams' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'QR-Code zum Beitreten' })).toBeNull();
  });

  test('solo games list players as sides', async () => {
    stubDisplay();
    const { push } = renderStage(`/display/${TOKEN}`);
    push(
      view(
        [
          { type: 'game.start' },
          { type: 'round.intro' },
          { type: 'thinking.start' },
          { type: 'thinking.end' },
        ],
        { teamMode: 'solo' },
        ['Mia', 'Cem'],
      ),
    );
    const rail = await screen.findByRole('list', { name: 'Spieler' });
    expect(rail.textContent).toContain('Mia');
    expect(scene().textContent).toContain('Am Zug: Mia');
  });
});

describe('rolling digits', () => {
  test('rising numbers roll forward across the carry, falling ones backward', () => {
    expect(wheelStep(9, 0, true)).toEqual({ to: 10, shift: 0 });
    expect(wheelStep(7, 2, true)).toEqual({ to: 12, shift: 0 });
    expect(wheelStep(2, 7, false)).toEqual({ to: 7, shift: 10 });
    expect(wheelStep(18, 5, true)).toEqual({ to: 15, shift: -10 });
    expect(wheelStep(4, 4, true)).toBeNull();
  });
});
