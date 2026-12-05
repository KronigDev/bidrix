import { act, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { ConnectionBar } from '../src/features/system/Reconnect.tsx';
import { i18n } from '../src/lib/i18n.ts';
import {
  Avatar,
  Button,
  ConfirmDialog,
  Dialog,
  DURATION,
  IconButton,
  TeamChip,
  Timer,
  useMotionDuration,
} from '../src/ui/index.ts';

describe('base components', () => {
  test('busy button is disabled and announces', () => {
    render(
      <Button variant="primary" busy>
        Speichern
      </Button>,
    );
    const b = screen.getByRole('button', { name: /Speichern/u });
    expect(b.hasAttribute('disabled')).toBe(true);
    expect(b.getAttribute('aria-busy')).toBe('true');
  });

  test('confirm dialog traps focus and closes on Escape', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        trigger={<Button variant="danger">Spiel beenden</Button>}
        title="Spiel beenden?"
        body="Das Spiel wird für alle beendet."
        confirmLabel="Beenden"
        cancelLabel="Abbrechen"
        tone="danger"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Spiel beenden' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Spiel beenden' }));
    await user.click(screen.getByRole('button', { name: 'Beenden' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  test('avatar is deterministic', () => {
    const a = render(<Avatar seed="anna-1" name="Anna" size={40} />).container.innerHTML;
    const b = render(<Avatar seed="anna-1" name="Anna" size={40} />).container.innerHTML;
    const c = render(<Avatar seed="ben-7" name="Ben" size={40} />).container.innerHTML;
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(screen.getAllByText('A').length).toBeGreaterThan(0);
  });

  test('timer counts down from server deadline with offset', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const timer = {
      kind: 'answer' as const,
      durationMs: 30_000,
      deadlineAt: 1_000_000 + 25_000 + 2_000,
      remainingMs: null,
      running: true,
      expired: false,
    };
    render(<Timer timer={timer} serverOffsetMs={2_000} label="Antwortzeit" />);
    const el = screen.getByRole('timer', { name: 'Antwortzeit' });
    expect(el.textContent).toContain('0:25');
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(el.textContent).toContain('0:15');
  });

  test('paused timer shows the frozen remaining time', () => {
    const timer = {
      kind: 'thinking' as const,
      durationMs: 60_000,
      deadlineAt: null,
      remainingMs: 42_300,
      running: false,
      expired: false,
    };
    render(<Timer timer={timer} serverOffsetMs={0} label="Überlegungszeit" />);
    expect(screen.getByRole('timer').textContent).toContain('0:43');
  });
});

describe('design system states', () => {
  test('buttons are reachable by keyboard and never suppress the focus ring', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button variant="primary">Bieten</Button>
        <IconButton label="Mehr" icon={<span />} />
      </>,
    );
    await user.tab();
    const bid = screen.getByRole('button', { name: 'Bieten' });
    expect(document.activeElement).toBe(bid);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Mehr' }));
    for (const b of screen.getAllByRole('button')) expect(b.className).not.toMatch(/outline-none|outline-0/u);
  });

  test('disabled button ignores clicks and is skipped by Tab', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>
          Passen
        </Button>
        <Button>Weiter</Button>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Passen' }));
    expect(onClick).not.toHaveBeenCalled();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Weiter' }));
  });

  test('busy button keeps its label for assistive tech and its width', () => {
    render(
      <Button variant="primary" size="xl" busy>
        Gebot abgeben
      </Button>,
    );
    const b = screen.getByRole('button', { name: /Gebot abgeben/u });
    expect(b.getAttribute('aria-busy')).toBe('true');
    expect(b.querySelector('.opacity-0')?.textContent).toBe('Gebot abgeben');
    // Nur gesperrte, nicht beschäftigte Knöpfe werden blass: der Spinner bleibt voll sichtbar.
    expect(b.className).not.toMatch(/(^|\s)disabled:opacity/u);
    expect(b.className).toContain('[&:disabled:not([aria-busy])]:opacity-50');
  });

  test('dialog traps focus, closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(
      <Dialog trigger={<Button>Regeln</Button>} title="Regeln" closeLabel="Schließen">
        <Button>Verstanden</Button>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: 'Regeln' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test('controlled dialogs without a trigger return focus to the opener on Escape', async () => {
    const user = userEvent.setup();
    function Harness({ confirm }: { confirm: boolean }) {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button
            onClick={() => {
              setOpen(true);
            }}
          >
            Öffnen
          </Button>
          {confirm ? (
            <ConfirmDialog
              open={open}
              onOpenChange={setOpen}
              title="Wirklich?"
              body="Text"
              confirmLabel="Ja"
              cancelLabel="Abbrechen"
              onConfirm={() => undefined}
            />
          ) : (
            <Dialog open={open} onOpenChange={setOpen} title="Titel" closeLabel="Schließen">
              <Button>Innen</Button>
            </Dialog>
          )}
        </>
      );
    }
    for (const confirm of [true, false]) {
      const { unmount } = render(<Harness confirm={confirm} />);
      const opener = screen.getByRole('button', { name: 'Öffnen' });
      opener.focus();
      await user.keyboard('{Enter}');
      expect(screen.getByRole(confirm ? 'alertdialog' : 'dialog')).toBeTruthy();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole(confirm ? 'alertdialog' : 'dialog')).toBeNull();
      expect(document.activeElement, confirm ? 'ConfirmDialog' : 'Dialog').toBe(opener);
      unmount();
    }
  });

  test('motion durations come from the tokens when motion is allowed', () => {
    const { result } = renderHook(() => useMotionDuration('stage'));
    expect(result.current).toBe(DURATION.stage);
  });

  test('team chip carries its colour as data and its name as text', () => {
    render(<TeamChip color="coral" name="Die Bieter" />);
    const chip = screen.getByText('Die Bieter').closest('[data-team]');
    expect(chip?.getAttribute('data-team')).toBe('coral');
    expect(chip?.className).toMatch(/bg-team/u);
  });
});

describe('connection bar', () => {
  test('uses the planned wording while reconnecting', async () => {
    render(<ConnectionBar status="reconnecting" />);
    expect(screen.getByRole('status').textContent).toBe('Verbindung wird wiederhergestellt …');
    await act(() => i18n.changeLanguage('en'));
    expect(screen.getByRole('status').textContent).toBe('Restoring connection …');
  });
});
