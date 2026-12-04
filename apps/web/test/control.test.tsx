import { CLIENT_EVENTS, SERVER_EVENTS } from '@bidrix/shared';
import type { HostView } from '@bidrix/game-engine';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';
import { availableActions } from '../src/features/host/actions.ts';
import { i18n } from '../src/lib/i18n.ts';
import { SHORTCUTS } from '../src/lib/shortcuts.ts';
import { FakeSocket } from './fake-socket.ts';
import { hostView, TO, type Step } from './game-fixtures.ts';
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

const TURN: Step[] = [
  ...TO.thinking,
  { type: 'thinking.end' },
  { type: 'turns.open' },
  { type: 'turn.start', playerId: 'p1' },
];
const SUBMITTED: Step[] = [...TURN, [{ type: 'answer.submit', text: 'Rot', noteItemId: null }, 'p1']];

const ids = (v: HostView) => availableActions(v).map((a) => a.id);
const primary = (v: HostView) => availableActions(v).filter((a) => a.primary);

async function openControl(view: HostView) {
  const sock = new FakeSocket();
  sock.reply = (event) =>
    event === CLIENT_EVENTS.command ? { ok: true, version: view.version + 1 } : undefined;
  stubFetch({
    'GET /api/instance': [200, INSTANCE],
    'GET /api/auth/me': [200, ME],
    [`GET /api/rooms/${ROOM_ID}`]: [200, { room: ROOM, game: null }],
  });
  renderApp(`/app/rooms/${ROOM_ID}`, () => sock);
  await screen.findByRole('heading', { name: 'Spieleabend' });
  act(() => {
    sock.fire('connect');
    sock.fire(SERVER_EVENTS.state, { view, serverNow: 1_000_000 });
  });
  await screen.findByRole('region', { name: 'Aktionen' });
  const commands = () =>
    sock.sentOf(CLIENT_EVENTS.command).map((a) => (a[0] as { command: Record<string, unknown> }).command);
  return { sock, commands };
}

describe('live control desk', () => {
  test('available actions follow the phase', () => {
    expect(primary(hostView(['Anna', 'Ben'])).map((a) => a.id)).toEqual(['game.start']);
    const thinking = hostView(['Anna', 'Ben'], TO.thinking);
    expect(primary(thinking).map((a) => a.id)).toEqual(['thinking.end']);
    expect(ids(thinking)).toEqual(expect.arrayContaining(['timer.pause', 'timer.plus', 'timer.minus']));
    const submitted = hostView(['Anna', 'Ben'], SUBMITTED);
    expect(ids(submitted)).toEqual(
      expect.arrayContaining(['judge.correct', 'judge.wrong', 'judge.duplicate']),
    );
    expect(primary(submitted).map((a) => a.id)).toEqual(['judge.correct']);
    expect(availableActions(submitted).find((a) => a.id === 'judge.correct')?.command).toMatchObject({
      type: 'answer.judge',
      verdict: 'correct',
      answerId: 'a1',
    });
    for (const steps of [TO.roundPrep, TO.thinking, TURN, SUBMITTED])
      expect(primary(hostView(['Anna', 'Ben'], steps))).toHaveLength(1);
  });

  test('duplicate names the revealed answer and is disabled without one', () => {
    const dup = (v: HostView) => availableActions(v).find((a) => a.id === 'judge.duplicate');
    // „Rot“ ist noch nicht aufgedeckt: Duplikat ergibt keinen Sinn.
    expect(dup(hostView(['Anna', 'Ben'], SUBMITTED))?.disabled).toBe(true);
    const again = hostView(
      ['Anna', 'Ben'],
      [
        ...SUBMITTED,
        { type: 'answer.judge', verdict: 'correct', answerId: 'a1' },
        [{ type: 'answer.submit', text: 'rot', noteItemId: null }, 'p1'],
      ],
    );
    expect(dup(again)?.disabled).toBeFalsy();
    expect(dup(again)?.command).toEqual({ type: 'answer.judge', verdict: 'duplicate', answerId: 'a1' });
    const typo = hostView(
      ['Anna', 'Ben'],
      [
        ...SUBMITTED,
        { type: 'answer.judge', verdict: 'correct', answerId: 'a6' },
        [{ type: 'answer.submit', text: 'Violet', noteItemId: null }, 'p1'],
      ],
    );
    // Tippfehler: kein exakter Treffer, aber ein aufgedeckter Vorschlag.
    expect(dup(typo)?.command).toMatchObject({ verdict: 'duplicate', answerId: 'a6' });
  });

  test('enter confirms the suggested match once even on double press', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(hostView(['Anna', 'Ben'], SUBMITTED));
    await user.keyboard('{Enter}{Enter}');
    await waitFor(() => {
      expect(commands().filter((c) => c.type === 'answer.judge')).toHaveLength(1);
    });
    await new Promise((r) => setTimeout(r, 30));
    await user.keyboard('{Enter}');
    expect(commands().filter((c) => c.type === 'answer.judge')).toEqual([
      expect.objectContaining({ verdict: 'correct', answerId: 'a1' }),
    ]);
  });

  test('a second enter while the verdict is in flight sends no second judge, even after a version bump', async () => {
    const user = userEvent.setup();
    const view = hostView(['Anna', 'Ben'], SUBMITTED);
    const { sock, commands } = await openControl(view);
    // Urteil bleibt unbeantwortet, bis der Test es freigibt.
    const pending: ((ack: unknown) => void)[] = [];
    sock.reply = (event, payload) => {
      if (event !== CLIENT_EVENTS.command) return undefined;
      const { command } = payload as { command: { type: string } };
      return command.type === 'answer.judge' ? undefined : { ok: true, version: view.version + 1 };
    };
    const judges = () => commands().filter((c) => c.type === 'answer.judge');
    await user.keyboard('{Enter}');
    expect(judges()).toHaveLength(1);
    const first = sock.sent.filter((s) => s.event === CLIENT_EVENTS.command).at(-1);
    pending.push(first?.args.at(-1) as (ack: unknown) => void);
    // Anderer Zustand (z. B. Anwesenheit/Timer) hebt die Version, der Versuch ist weiter offen.
    act(() => {
      sock.fire(SERVER_EVENTS.state, { view: { ...view, version: view.version + 1 }, serverNow: 1_000_000 });
    });
    await user.keyboard('{Enter}');
    // Bestätigung kommt vor dem neuen Zustand an; danach noch einmal Enter.
    await act(async () => {
      pending[0]?.({ ok: true, version: view.version + 2 });
      await Promise.resolve();
    });
    await user.keyboard('{Enter}');
    await new Promise((r) => setTimeout(r, 30));
    expect(judges()).toHaveLength(1);
  });

  test('selected revealed rows get a frame and focus ring that contrast with the board', async () => {
    const user = userEvent.setup();
    const view = hostView(
      ['Anna', 'Ben'],
      [...SUBMITTED, { type: 'answer.judge', verdict: 'correct', answerId: 'a1' }, { type: 'round.end' }],
    );
    await openControl(view);
    const revealed = screen.getByRole('button', { name: /^Rot/u });
    const open = screen.getByRole('button', { name: /^Orange/u });
    await user.click(revealed);
    await user.click(open);
    await user.click(revealed);
    const row = revealed.closest('li');
    expect(row?.className).toContain('bg-board');
    // Außen: Textfarbe statt Fokusblau (Blau auf Blau wäre unsichtbar); innen: Fokusring in board-ink.
    expect(row?.className).toContain('outline-ink');
    expect(row?.className).not.toContain('outline-focus');
    expect(revealed.className).toContain('[--lx-focus:var(--lx-board-ink)]');
    await user.click(open);
    expect(open.closest('li')?.className).toContain('outline-focus');
    expect(open.className).not.toContain('--lx-focus');
  });

  test('after undo the same attempt can be judged again', async () => {
    const user = userEvent.setup();
    const view = hostView(['Anna', 'Ben'], SUBMITTED);
    const { sock, commands } = await openControl(view);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(commands().filter((c) => c.type === 'answer.judge')).toHaveLength(1);
    });
    // Undo stellt denselben Versuch mit neuer Version wieder her.
    act(() => {
      sock.fire(SERVER_EVENTS.state, { view: { ...view, version: view.version + 2 }, serverNow: 1_000_000 });
    });
    await new Promise((r) => setTimeout(r, 30));
    await user.keyboard('f');
    await waitFor(() => {
      expect(commands().filter((c) => c.type === 'answer.judge')).toHaveLength(2);
    });
  });

  test('space is only captured when it toggles the timer, otherwise the page scrolls', async () => {
    const { commands } = await openControl(hostView(['Anna', 'Ben'], TO.roundPrep));
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(true);
    cleanup();
    const live = await openControl(hostView(['Anna', 'Ben'], TO.thinking));
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
    await waitFor(() => {
      expect(live.commands().map((c) => c.type)).toContain('timer.pause');
    });
    expect(commands()).toEqual([]);
  });

  test('space does not toggle timer while typing in the manual answer field', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(hostView(['Anna', 'Ben'], TURN));
    const field = screen.getByLabelText('Antwort erfassen');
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

  test('score adjust requires reason and confirmation', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(hostView(['Anna', 'Ben'], TO.thinking));
    const row = screen.getByRole('listitem', { name: /Anna/u });
    await user.click(within(row).getByRole('button', { name: 'Punkte korrigieren' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Punkte'), '3');
    await user.click(within(dialog).getByRole('button', { name: 'Weiter' }));
    expect(within(dialog).getByText('Bitte einen Grund angeben.')).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Grund'), 'Schiedsrichterentscheid');
    await user.click(within(dialog).getByRole('button', { name: 'Weiter' }));
    expect(commands().some((c) => c.type === 'score.adjust')).toBe(false);
    expect(within(dialog).getByText('Anna: +3 Punkte')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => {
      expect(commands()).toContainEqual(
        expect.objectContaining({
          type: 'score.adjust',
          playerId: 'p1',
          delta: 3,
          reason: 'Schiedsrichterentscheid',
        }),
      );
    });
  });

  test('undo is disabled when nothing to undo', async () => {
    const user = userEvent.setup();
    const { commands } = await openControl(hostView(['Anna', 'Ben'], TO.roundPrep));
    expect(
      screen.getAllByRole('button', { name: /Rückgängig/u }).every((b) => b.hasAttribute('disabled')),
    ).toBe(true);
    await user.keyboard('u');
    expect(commands().some((c) => c.type === 'undo')).toBe(false);
  });

  test('shortcut help lists every shortcut', async () => {
    const user = userEvent.setup();
    await openControl(hostView(['Anna', 'Ben'], TO.thinking));
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Tastenkürzel' });
    for (const s of SHORTCUTS) expect(within(dialog).getByText(i18n.t(s.labelKey))).toBeTruthy();
    expect(SHORTCUTS.map((s) => s.key)).toEqual(['Enter', 'F', 'D', 'Space', 'N', 'U', 'R', '?', 'Esc']);
  });
});
