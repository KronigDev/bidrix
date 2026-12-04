import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { ConnectionBar } from '../src/features/system/Reconnect.tsx';
import { i18n } from '../src/lib/i18n.ts';
import { Avatar, Button, ConfirmDialog, Timer } from '../src/ui/index.ts';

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

describe('connection bar', () => {
  test('uses the planned wording while reconnecting', async () => {
    render(<ConnectionBar status="reconnecting" />);
    expect(screen.getByRole('status').textContent).toBe('Verbindung wird wiederhergestellt …');
    await act(() => i18n.changeLanguage('en'));
    expect(screen.getByRole('status').textContent).toBe('Restoring connection …');
  });
});
