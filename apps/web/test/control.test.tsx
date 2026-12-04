import { CLIENT_EVENTS, SERVER_EVENTS, type GameConfig } from '@bidrix/shared';
import { apply, projectHost, type Command, type GameState, type HostView } from '@bidrix/game-engine';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { availableActions, judgeCandidate } from '../src/features/host/actions.ts';
import { SHORTCUT_GUARD_MS } from '../src/features/host/Control.tsx';
import { autoTake, searchAnswers } from '../src/features/host/solutionSearch.ts';
import { i18n } from '../src/lib/i18n.ts';
import { SHORTCUTS } from '../src/lib/shortcuts.ts';
import { FakeSocket } from './fake-socket.ts';
import { gameState, guest, hostView, Q_FARBEN, T1, T2, TEAMS, type Step } from './game-fixtures.ts';
import { INSTANCE, renderApp, stubFetch } from './render.tsx';

const ME = { user: { id: 'u1', username: 'anna', role: 'moderator', mustChangePassword: false } };
const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const ROOM = {
  id: ROOM_ID,
  code: 'ABC234',
  name: 'Spieleabend',
  status: 'playing',
  locked: false,
  hasPin: false,
  spectatorsEnabled: false,
  questionSetId: 's1',
  spectatorToken: null,
  displayToken: 'd1',
  joinUrl: 'http://x/join/ABC234',
  createdAt: '2026-12-03T20:00:00.000Z',
};

const PLAYERS = ['Anna', 'Ben'];
/** Zwei Teams (Anna → Team 1, Ben + Gast Opa Kurt → Team 2), Spiel bis zur Überlegungszeit. */
const SETUP: Step[] = [
  ...TEAMS,
  guest('g1', 'Opa Kurt'),
  { type: 'team.assign', playerId: 'p1', teamId: T1 },
  { type: 'team.assign', playerId: 'p2', teamId: T2 },
  { type: 'team.assign', playerId: 'g1', teamId: T2 },
];
const THINKING: Step[] = [
  ...SETUP,
  { type: 'game.start' },
  { type: 'round.intro' },
  { type: 'thinking.start' },
];
/** Bietphase: Team 1 eröffnet (Rotation, Runde 1). */
const BIDDING: Step[] = [...THINKING, { type: 'thinking.end' }];
const BID3: Step[] = [...BIDDING, { type: 'bid.place', sideId: T1, amount: 3 }];
/** Beweis: Team 1 hat 3 geboten, Team 2 passt. */
const PROVING: Step[] = [...BID3, { type: 'bid.pass', sideId: T2 }];
const submit = (text: string): Step => [{ type: 'proof.submit', text }, 'p1'];

const view = (steps: Step[], config: Partial<GameConfig> = {}) => hostView(PLAYERS, steps, config);

/** Drei Teams: Team 1 bietet 3, Team 2 ist am Zug. */
const THREE: Step[] = [
  ...SETUP,
  { type: 'team.create', team: { id: 'T3', name: 'Team 3', color: 'lime' } },
  { type: 'game.start' },
  { type: 'round.intro' },
  { type: 'thinking.start' },
  { type: 'thinking.end' },
  { type: 'bid.place', sideId: T1, amount: 3 },
];

/**
 * Laufendes Spiel wie am Server: jedes Kommando der Regie wird mit der echten Engine angewandt; der neue Zustand
 * kommt – wie in service.ts/hub.ts – VOR der Bestätigung (Mikrotask vor der Ack-Mikrotask).
 */
function liveGame(steps: Step[], config: Partial<GameConfig> = {}) {
  let state: GameState = gameState(PLAYERS, steps, config);
  let n = 0;
  const ctx = (actor: { role: 'host' } | { role: 'player'; playerId: string }) => ({
    now: 1_000_000,
    actor,
    random: () => 0.42,
    newId: () => `live-${String(++n)}`,
  });
  return {
    get view(): HostView {
      return projectHost(state);
    },
    /** Kommando anwenden; `null`, wenn die Engine ablehnt. */
    apply(command: Command, playerId?: string): HostView | null {
      const r = apply(state, command, ctx(playerId ? { role: 'player', playerId } : { role: 'host' }));
      if (!r.ok) return null;
      state = r.state;
      return projectHost(state);
    },
  };
}
type LiveGame = ReturnType<typeof liveGame>;

afterEach(() => {
  vi.useRealTimers();
});

async function openControl(v: HostView, events: unknown[] = [], game?: LiveGame) {
  const sock = new FakeSocket();
  sock.reply = (event, payload) => {
    if (event !== CLIENT_EVENTS.command) return undefined;
    if (!game) return { ok: true, version: v.version + 1 };
    const { expectedVersion: _v, ...command } = (
      payload as { command: Command & { expectedVersion?: number } }
    ).command;
    const next = game.apply(command);
    if (!next) return { ok: false, error: 'INVALID_STATE' };
    // Reihenfolge des Servers: erst `state`, dann die Bestätigung.
    queueMicrotask(() => {
      act(() => {
        sock.fire(SERVER_EVENTS.state, { view: next, serverNow: 1_000_000, events: [] });
      });
    });
    return { ok: true, version: next.version };
  };
  stubFetch({
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, ME],
    [`GET /api/rooms/${ROOM_ID}`]: [200, { room: ROOM, game: null }],
  });
  renderApp(`/app/rooms/${ROOM_ID}`, () => sock);
  await screen.findByRole('heading', { name: 'Spieleabend' });
  act(() => {
    sock.fire('connect');
    sock.fire(SERVER_EVENTS.state, { view: v, serverNow: 1_000_000, events });
  });
  await screen.findByRole('region', { name: 'Aktionen' });
  const commands = () =>
    sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);
  const push = (next: HostView, evs: unknown[] = []) => {
    act(() => {
      sock.fire(SERVER_EVENTS.state, { view: next, serverNow: 1_000_000, events: evs });
    });
  };
  return { sock, commands, push };
}

const strip = (c: Record<string, unknown>) => {
  const { expectedVersion: _v, ...rest } = c;
  return rest;
};

describe('bidding desk', () => {
  test('digits + Enter record a bid for the side at turn; the typed value replaces the prefill', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(BIDDING, { maxBid: 'unlimited' }));
    const field = screen.getByLabelText('Gebot für Team 1');
    expect((field as HTMLInputElement).value).toBe('1');
    await user.keyboard('4');
    expect(document.activeElement).toBe(field);
    await user.keyboard('2{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'bid.place', sideId: T1, amount: 42 });
    });
  });

  test('Enter in the bid field records the prefilled minimum for the next side', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(BID3));
    const field = screen.getByLabelText('Gebot für Team 2');
    expect((field as HTMLInputElement).value).toBe('4');
    await user.click(field);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'bid.place', sideId: T2, amount: 4 });
    });
  });

  test('P passes for the side at turn, but not for the opener', async () => {
    const user = userEvent.setup();
    const opening = await openControl(view(BIDDING));
    expect(screen.getByRole('button', { name: /Passen/u }).hasAttribute('disabled')).toBe(true);
    await user.keyboard('p');
    expect(opening.commands().some((c) => c.type === 'bid.pass')).toBe(false);
    opening.push(view(BID3));
    // Der Zug wechselte gerade: erst nach dem Doppeldruckschutz zählt P.
    await new Promise((r) => setTimeout(r, SHORTCUT_GUARD_MS + 20));
    await user.keyboard('p');
    await waitFor(() => {
      expect(opening.commands().map(strip)).toContainEqual({ type: 'bid.pass', sideId: T2 });
    });
  });

  test('the ladder labels timeout passes and host passes differently', async () => {
    // Drei Teams: Team 1 bietet 3, Team 2 passt, Team 3 ist am Zug – die Bietphase läuft weiter.
    const three = view(
      [
        ...SETUP,
        { type: 'team.create', team: { id: 'T3', name: 'Team 3', color: 'lime' } },
        { type: 'game.start' },
        { type: 'round.intro' },
        { type: 'thinking.start' },
        { type: 'thinking.end' },
        { type: 'bid.place', sideId: T1, amount: 3 },
        { type: 'bid.pass', sideId: T2 },
      ],
      { bidSeconds: 30 },
    );
    expect(three.phase).toBe('bidding');
    const at = three.round?.bidding?.history.at(-1)?.at ?? 0;
    // Gleiche Zeitmarke und Seite wie der Pass von Team 2, Ereignis mit `timeout` → Zeitablauf.
    await openControl(three, [
      { type: 'bid.passed', audience: 'public', at, data: { sideId: T2, amount: null, timeout: true } },
    ]);
    const ladder = screen.getByRole('list', { name: 'Gebotsleiter' });
    expect(within(ladder).getByText('Zeit abgelaufen')).toBeTruthy();
    expect(within(ladder).queryByText('Regie: Pass')).toBeNull();
    cleanup();
    // Nach dem Neuladen (keine Ereignisse) trägt der Historieneintrag selbst `timeout: true`.
    const b = three.round?.bidding;
    if (!b) throw new Error('bidding');
    const flagged: HostView = {
      ...three,
      round: three.round && {
        ...three.round,
        bidding: { ...b, history: b.history.map((h, i) => (i === 1 ? { ...h, timeout: true as const } : h)) },
      },
    };
    await openControl(flagged);
    expect(
      within(screen.getByRole('list', { name: 'Gebotsleiter' })).getByText('Zeit abgelaufen'),
    ).toBeTruthy();
    cleanup();
    await openControl(three);
    const plain = screen.getByRole('list', { name: 'Gebotsleiter' });
    expect(within(plain).getByText('Regie: Pass')).toBeTruthy();
    expect(within(plain).queryByText('Zeit abgelaufen')).toBeNull();
  });

  test('P right after the turn changed is swallowed for 300 ms', async () => {
    const user = userEvent.setup();
    const game = liveGame(THREE);
    const { commands } = await openControl(game.view, [], game);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    await user.keyboard('p');
    await screen.findByLabelText('Gebot für Team 3');
    await user.keyboard('p');
    expect(commands().filter((c) => c.type === 'bid.pass')).toHaveLength(1);
    vi.setSystemTime(5_000_000 + 301);
    await user.keyboard('p');
    await waitFor(() => {
      expect(commands().filter((c) => c.type === 'bid.pass')).toHaveLength(2);
    });
  });

  test('after a bid from the field the next side’s field has focus again', async () => {
    const user = userEvent.setup();
    const game = liveGame(THREE);
    await openControl(game.view, [], game);
    await user.keyboard('4{Enter}');
    const next = await screen.findByLabelText('Gebot für Team 3');
    await waitFor(() => {
      expect(document.activeElement).toBe(next);
    });
  });

  test('award is disabled while the game is paused', async () => {
    await openControl(view([...BID3, { type: 'game.pause' }]));
    expect(screen.getByRole('button', { name: 'Zuschlag …' }).hasAttribute('disabled')).toBe(true);
  });

  test('award dialog awards any side of the round an amount up to the maximum', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(BIDDING));
    await user.click(screen.getByRole('button', { name: 'Zuschlag …' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Team 2' }));
    const amount = within(dialog).getByLabelText('Gebot');
    await user.clear(amount);
    await user.type(amount, '7');
    await user.click(within(dialog).getByRole('button', { name: 'Zuschlag erteilen' }));
    expect(within(dialog).getByText(/höchstens 6/u)).toBeTruthy();
    await user.clear(amount);
    await user.type(amount, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Zuschlag erteilen' }));
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'bid.award', sideId: T2, amount: 5 });
    });
  });

  test('closing the bidding needs a high bid', async () => {
    const user = userEvent.setup();
    const first = await openControl(view(BIDDING));
    expect(screen.getByRole('button', { name: 'Bieten beenden' }).hasAttribute('disabled')).toBe(true);
    first.push(view(BID3));
    await user.click(screen.getByRole('button', { name: 'Bieten beenden' }));
    await waitFor(() => {
      expect(first.commands().map(strip)).toContainEqual({ type: 'bidding.close' });
    });
  });

  test('host chooses the opener when the rule says so', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(BIDDING, { openerRule: 'host' }));
    expect(screen.queryByLabelText(/Gebot für/u)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Team 2 eröffnet' }));
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'bidding.setOpener', sideId: T2 });
    });
  });
});

describe('proof desk', () => {
  test('R judges the selected attempt with its preselected match', async () => {
    const user = userEvent.setup();
    const v = view([...PROVING, submit('rot'), submit('Blaau')]);
    const [rot, blau] = v.round?.proving?.attempts ?? [];
    const { commands } = await openControl(v);
    const inbox = screen.getByRole('listbox', { name: 'Eingang' });
    expect(within(inbox).getAllByRole('option')).toHaveLength(2);
    await user.keyboard('r');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'proof.judge',
        attemptId: rot?.id,
        verdict: 'correct',
        answerId: 'a1',
      });
    });
    // Pfeil nach unten wählt den zweiten Versuch; der beste Vorschlag (Blau) ist vorausgewählt.
    await user.keyboard('{ArrowDown}r');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'proof.judge',
        attemptId: blau?.id,
        verdict: 'correct',
        answerId: 'a5',
      });
    });
  });

  test('solution pick buttons: the accessible name starts with the visible text (WCAG 2.5.3)', async () => {
    const user = userEvent.setup();
    const v = view([...PROVING, submit('rot')]);
    const [rot] = v.round?.proving?.attempts ?? [];
    const { commands } = await openControl(v);
    const solutions = screen.getByRole('region', { name: 'Lösungen' });
    const pick = within(solutions).getByRole('button', { name: /^1\s*Rot.*als richtig werten$/u });
    expect(pick.getAttribute('aria-label')).toBeNull();
    // Kein aria-label, das den sichtbaren Text ersetzt: der Name ist der sichtbare Inhalt plus die Aktion.
    for (const b of within(solutions).getAllByRole('button')) expect(b.getAttribute('aria-label')).toBeNull();
    await user.click(pick);
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'proof.judge',
        attemptId: rot?.id,
        verdict: 'correct',
        answerId: 'a1',
      });
    });
  });

  test('F judges wrong, D duplicate on a revealed match; a double press sends once', async () => {
    const user = userEvent.setup();
    const v = view([
      ...PROVING,
      { type: 'proof.record', text: 'rot', answerId: 'a1' },
      submit('Rot'),
      submit('Pizza'),
    ]);
    const [, again, pizza] = v.round?.proving?.attempts ?? [];
    const { commands } = await openControl(v);
    await user.keyboard('dd');
    await new Promise((r) => setTimeout(r, 30));
    expect(commands().filter((c) => c.type === 'proof.judge')).toEqual([
      expect.objectContaining({ attemptId: again?.id, verdict: 'duplicate', answerId: 'a1' }),
    ]);
    await user.keyboard('{ArrowDown}f');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'proof.judge',
        attemptId: pizza?.id,
        verdict: 'wrong',
      });
    });
  });

  test('R without a candidate opens the solution search for that attempt', async () => {
    const user = userEvent.setup();
    const v = view([...PROVING, submit('Banane')]);
    const id = v.round?.proving?.attempts[0]?.id;
    const { commands } = await openControl(v);
    await user.keyboard('r');
    const search = screen.getByRole('combobox', { name: /Lösung für „Banane“/u });
    expect(document.activeElement).toBe(search);
    expect(commands().some((c) => c.type === 'proof.judge')).toBe(false);
    await user.keyboard('viol{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'proof.judge',
        attemptId: id,
        verdict: 'correct',
        answerId: 'a6',
      });
    });
  });

  test('free-text capture: Enter takes a sure match, Shift+Enter records as wrong in one command', async () => {
    const user = userEvent.setup();
    const game = liveGame(PROVING);
    const { commands } = await openControl(game.view, [], game);
    const field = screen.getByRole('combobox', { name: 'Begriff erfassen' });
    await user.click(field);
    await user.keyboard('gel');
    expect(
      within(screen.getByRole('listbox', { name: 'Treffer' })).getAllByRole('option')[0]?.textContent,
    ).toMatch(/Gelb/u);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'proof.record', text: 'gel', answerId: 'a3' });
    });
    await waitFor(() => {
      expect((field as HTMLInputElement).value).toBe('');
    });
    await user.keyboard('Pizza{Shift>}{Enter}{/Shift}');
    await waitFor(() => {
      expect(game.view.round?.proving?.attempts.at(-1)).toMatchObject({ text: 'Pizza', verdict: 'wrong' });
    });
    // Ein Kommando, kein Folgeurteil: der Zustand kam vor der Bestätigung.
    const sent = commands().map(strip);
    expect(sent.filter((c) => c.type === 'proof.judge')).toEqual([]);
    expect(sent).toContainEqual({ type: 'proof.record', text: 'Pizza', verdict: 'wrong' });
  });

  test('state before ack: a revealed match is recorded as duplicate atomically, nothing stays pending', async () => {
    const user = userEvent.setup();
    const game = liveGame([...PROVING, { type: 'proof.record', text: 'rot', answerId: 'a1' }]);
    const { commands } = await openControl(game.view, [], game);
    const field = screen.getByRole('combobox', { name: 'Begriff erfassen' });
    await user.click(field);
    await user.keyboard('Rot{Enter}');
    await waitFor(() => {
      expect(game.view.round?.proving?.attempts.at(-1)).toMatchObject({ text: 'Rot', verdict: 'duplicate' });
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(commands().map(strip)).toEqual([
      { type: 'proof.record', text: 'Rot', answerId: 'a1', verdict: 'duplicate' },
    ]);
    expect(game.view.round?.proving?.attempts.filter((a) => a.verdict === 'pending')).toEqual([]);
    expect(screen.queryByRole('listbox', { name: 'Eingang' })).toBeNull();
  });

  test('Enter takes only exact or word-start matches; a substring hit needs ↓ first', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(PROVING));
    const field = screen.getByRole('combobox', { name: 'Begriff erfassen' });
    await user.click(field);
    await user.keyboard('lb');
    expect(screen.getByRole('listbox', { name: 'Treffer' }).textContent).toMatch(/Gelb/u);
    expect(field.getAttribute('aria-activedescendant')).toBeNull();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'proof.record', text: 'lb' });
    });
    await user.clear(field);
    await user.keyboard('lb{ArrowDown}{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'proof.record', text: 'lb', answerId: 'a3' });
    });
  });

  test('a double press of F after auto-advance is swallowed for 300 ms, then judges the next attempt', async () => {
    const user = userEvent.setup();
    const game = liveGame([...PROVING, submit('Pizza'), submit('Pasta')]);
    const { commands } = await openControl(game.view, [], game);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    await user.keyboard('f');
    const inbox = await screen.findByRole('listbox', { name: 'Eingang' });
    await waitFor(() => {
      expect(within(inbox).getAllByRole('option')).toHaveLength(1);
    });
    const next = within(inbox).getByRole('option', { selected: true });
    expect(next.textContent).toMatch(/Pasta/u);
    await user.keyboard('f');
    expect(commands().filter((c) => c.type === 'proof.judge')).toHaveLength(1);
    vi.setSystemTime(5_000_000 + 301);
    await user.keyboard('f');
    await waitFor(() => {
      expect(commands().filter((c) => c.type === 'proof.judge')).toHaveLength(2);
    });
    expect(game.view.round?.proving?.attempts.map((a) => a.verdict)).toEqual(['wrong', 'wrong']);
  });

  test('judged elsewhere: the selection moves to the next attempt, is announced and guarded', async () => {
    const user = userEvent.setup();
    const game = liveGame([...PROVING, submit('Pizza'), submit('Pasta'), submit('Pesto')]);
    const { commands, push } = await openControl(game.view, [], game);
    const inbox = screen.getByRole('listbox', { name: 'Eingang' });
    await user.keyboard('{ArrowDown}');
    expect(within(inbox).getByRole('option', { selected: true }).textContent).toMatch(/Pasta/u);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    // Ein anderer Weg (zweites Gerät) wertet „Pasta“.
    const pasta = game.view.round?.proving?.attempts[1]?.id ?? '';
    const judged = game.apply({ type: 'proof.judge', attemptId: pasta, verdict: 'wrong' });
    if (!judged) throw new Error('judge');
    push(judged);
    const sel = within(inbox).getByRole('option', { selected: true });
    expect(sel.textContent).toMatch(/Pesto/u);
    expect(screen.getByText('Auswahl weiter: „Pesto“')).toBeTruthy();
    await user.keyboard('r');
    expect(commands().some((c) => c.type === 'proof.judge')).toBe(false);
    expect(screen.queryByRole('combobox', { name: /Lösung für/u })).toBeNull();
    // Eigene Wahl hebt die Markierung auf.
    await user.keyboard('{ArrowUp}');
    expect(within(inbox).getByRole('option', { selected: true }).hasAttribute('data-auto')).toBe(false);
  });

  test('arrow keys do not move the inbox selection while focus sits in a desk column', async () => {
    const user = userEvent.setup();
    await openControl(view([...PROVING, submit('Pizza'), submit('Pasta')]));
    const inbox = screen.getByRole('listbox', { name: 'Eingang' });
    screen.getByRole('button', { name: 'Punkte korrigieren: Team 1' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(within(inbox).getByRole('option', { selected: true }).textContent).toMatch(/Pizza/u);
    inbox.focus();
    await user.keyboard('{ArrowDown}');
    expect(within(inbox).getByRole('option', { selected: true }).textContent).toMatch(/Pasta/u);
  });

  test('Enter with an ambiguous short prefix records pending; a full name is taken', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(PROVING));
    const field = screen.getByRole('combobox', { name: 'Begriff erfassen' });
    await user.click(field);
    // „g“ passt zu Gelb und Grün: nichts übernehmen.
    await user.keyboard('g{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'proof.record', text: 'g' });
    });
    await user.clear(field);
    await user.keyboard('Grün{Enter}');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'proof.record', text: 'Grün', answerId: 'a4' });
    });
  });

  test('own verdict: selection moves on quietly, but the double-press guard still holds', async () => {
    const user = userEvent.setup();
    const game = liveGame([...PROVING, submit('Pizza'), submit('Pasta')]);
    const { commands } = await openControl(game.view, [], game);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5_000_000);
    await user.keyboard('f');
    const inbox = screen.getByRole('listbox', { name: 'Eingang' });
    await waitFor(() => {
      expect(within(inbox).getAllByRole('option')).toHaveLength(1);
    });
    const sel = within(inbox).getByRole('option', { selected: true });
    expect(sel.textContent).toMatch(/Pasta/u);
    expect(sel.hasAttribute('data-auto')).toBe(false);
    expect(screen.queryByText(/Auswahl weiter/u)).toBeNull();
    await user.keyboard('f');
    expect(commands().filter((c) => c.type === 'proof.judge')).toHaveLength(1);
  });

  test('strikes can be adjusted and the proof ended with a chosen result', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(PROVING));
    expect(screen.getByText('3 Kreuze bis zum Scheitern')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kreuz entfernen' }).hasAttribute('disabled')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Kreuz hinzufügen' }));
    await user.click(screen.getByRole('button', { name: 'Beweis beenden …' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Gescheitert' }));
    await waitFor(() => {
      const sent = commands().map(strip);
      expect(sent).toContainEqual({ type: 'proof.strike', delta: 1 });
      expect(sent).toContainEqual({ type: 'proof.end', result: 'failure' });
    });
  });

  test('solution search ranks exact, prefix and alias hits and keeps revealed answers last', () => {
    const answers = Q_FARBEN.answers.map((a) => (a.id === 'a5' ? { ...a, aliases: ['Azur'] } : a));
    expect(searchAnswers('gruen', answers, new Set())[0]?.answerId).toBe('a4');
    expect(searchAnswers('Or', answers, new Set())[0]?.answerId).toBe('a2');
    expect(searchAnswers('azur', answers, new Set())[0]?.answerId).toBe('a5');
    const withRevealed = searchAnswers('r', answers, new Set(['a1']));
    expect(withRevealed.at(-1)?.answerId).toBe('a1');
    expect(searchAnswers('', answers, new Set())).toEqual([]);
  });

  test('auto-take: exact match, or the only sure hit from three characters on', () => {
    const answers = ['Bayern', 'Berlin', 'Brandenburg'].map((text, i) => ({
      id: `b${String(i)}`,
      text,
      aliases: i === 0 ? ['Freistaat Bayern'] : [],
    }));
    const take = (q: string) => autoTake(q, searchAnswers(q, answers, new Set()))?.text;
    expect(take('b')).toBeUndefined();
    expect(take('Be')).toBeUndefined();
    expect(take('Ber')).toBe('Berlin');
    expect(take('Berlin')).toBe('Berlin');
    expect(take('freistaat bayern')).toBe('Bayern');
    expect(take('erl')).toBeUndefined();
  });

  test('judge candidate: exact unrevealed first, then best unrevealed suggestion', () => {
    const v = view([...PROVING, submit('rot'), submit('Blaau'), submit('Banane')]);
    const [a, b, c] = v.round?.proving?.attempts ?? [];
    expect(judgeCandidate(v, a?.id ?? '')).toEqual({ answerId: 'a1', revealed: false });
    expect(judgeCandidate(v, b?.id ?? '')).toEqual({ answerId: 'a5', revealed: false });
    expect(judgeCandidate(v, c?.id ?? '')).toBeNull();
  });
});

describe('control desk', () => {
  test('undo button shows the last undoable action; Z undoes', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(BID3));
    const undo = screen.getByRole('button', { name: /Rückgängig: Gebot 3 \(Team 1\)/u });
    expect(undo.hasAttribute('disabled')).toBe(false);
    await user.keyboard('z');
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({ type: 'undo' });
    });
  });

  test('undo is disabled when nothing is undoable', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view([...SETUP, { type: 'game.start' }]));
    expect(screen.getByRole('button', { name: /^Rückgängig/u }).hasAttribute('disabled')).toBe(true);
    await user.keyboard('z');
    expect(commands().some((c) => c.type === 'undo')).toBe(false);
  });

  test('after a proof timeout the undo hint says the last verdict is reverted too', async () => {
    const v = view([
      ...PROVING,
      { type: 'proof.strike', delta: 1 },
      { type: 'proof.end', result: 'failure' },
    ]);
    const r = v.round;
    if (!r?.outcome) throw new Error('kein Ausgang');
    const timedOut: HostView = {
      ...v,
      lastUndoable: 'proof.strike',
      round: { ...r, outcome: { ...r.outcome, reason: 'timeout' } },
    };
    await openControl(timedOut);
    expect(screen.getByText(/nimmt auch das letzte Urteil zurück/u)).toBeTruthy();
  });

  test('pause freezes the timer display', async () => {
    const v = view(THINKING);
    const t = v.timer;
    if (!t) throw new Error('kein Timer');
    const running: HostView = { ...v, timer: { ...t, deadlineAt: Date.now() + 90_000, running: true } };
    const { push } = await openControl(running);
    const timer = () => screen.getByRole('timer', { name: 'Restzeit' }).textContent;
    expect(timer()).toMatch(/^1:(30|29)$/u);
    const paused = view([...THINKING, { type: 'game.pause' }]);
    push({
      ...paused,
      timer: { ...t, running: false, deadlineAt: null, remainingMs: 42_000 },
    });
    expect(timer()).toBe('0:42');
    expect(screen.getByText('Pausiert', { selector: '[data-timer-state]' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1100));
    expect(timer()).toBe('0:42');
  });

  test('space toggles the timer but not while typing in a field', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(PROVING, { proofSeconds: 120 }));
    const field = screen.getByRole('combobox', { name: 'Begriff erfassen' });
    await user.click(field);
    await user.keyboard('a b');
    expect((field as HTMLInputElement).value).toBe('a b');
    expect(commands().some((c) => c.type === 'timer.pause')).toBe(false);
    field.blur();
    await user.keyboard(' ');
    await waitFor(() => {
      expect(commands().some((c) => c.type === 'timer.pause')).toBe(true);
    });
  });

  test('sides column shows members, guests, scores and turn markers', async () => {
    await openControl(view(BID3));
    const sides = screen.getByRole('region', { name: 'Seiten' });
    const t1 = within(sides).getByRole('listitem', { name: /Team 1/u });
    const t2 = within(sides).getByRole('listitem', { name: /Team 2/u });
    expect(within(t1).getByText('Anna')).toBeTruthy();
    expect(within(t1).getByText('Höchstgebot')).toBeTruthy();
    expect(within(t2).getByText('am Zug')).toBeTruthy();
    expect(within(t2).getByText('Opa Kurt')).toBeTruthy();
    expect(within(t2).getByText('Gast')).toBeTruthy();
  });

  test('score adjust: side, delta within ±1000, reason required, then confirm', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(view(THINKING));
    const sides = screen.getByRole('region', { name: 'Seiten' });
    const row = within(sides).getByRole('listitem', { name: /Team 1/u });
    await user.click(within(row).getByRole('button', { name: 'Punkte korrigieren: Team 1' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: 'Team 1' }).checked).toBe(true);
    await user.type(within(dialog).getByLabelText('Punkte'), '1001');
    await user.click(within(dialog).getByRole('button', { name: 'Weiter' }));
    expect(within(dialog).getByText(/zwischen −1000 und \+1000/u)).toBeTruthy();
    expect(within(dialog).getByText('Bitte einen Grund angeben.')).toBeTruthy();
    await user.clear(within(dialog).getByLabelText('Punkte'));
    await user.type(within(dialog).getByLabelText('Punkte'), '-3');
    await user.click(within(dialog).getByRole('radio', { name: 'Team 2' }));
    await user.type(within(dialog).getByLabelText('Grund'), 'Schiedsrichterentscheid');
    await user.click(within(dialog).getByRole('button', { name: 'Weiter' }));
    expect(commands().some((c) => c.type === 'score.adjust')).toBe(false);
    expect(within(dialog).getByText('Team 2: −3 Punkte')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => {
      expect(commands().map(strip)).toContainEqual({
        type: 'score.adjust',
        sideId: T2,
        delta: -3,
        reason: 'Schiedsrichterentscheid',
      });
    });
  });

  test('available actions follow the phase with one primary in flow phases', () => {
    const primary = (v: HostView) =>
      availableActions(v)
        .filter((a) => a.primary)
        .map((a) => a.id);
    expect(primary(view([...SETUP, { type: 'game.start' }]))).toEqual(['round.intro']);
    expect(primary(view(THINKING))).toEqual(['thinking.end']);
    expect(primary(view(BID3))).toEqual(['bidding.close']);
    const ids = availableActions(view(THINKING)).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['timer.pause', 'timer.plus', 'timer.minus', 'undo']));
  });

  test('shortcut help lists every shortcut', async () => {
    const user = userEvent.setup();
    await openControl(view(THINKING));
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Tastenkürzel' });
    for (const s of SHORTCUTS) expect(within(dialog).getByText(i18n.t(s.labelKey))).toBeTruthy();
    expect(SHORTCUTS.map((s) => s.key)).toEqual(
      expect.arrayContaining(['0–9', 'Enter', 'P', 'R', 'F', 'D', 'Z', 'Space', 'N', '?', 'Esc']),
    );
  });
});
