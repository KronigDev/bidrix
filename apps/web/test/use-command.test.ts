import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { CommandAck } from '@bidrix/shared';
import type { Command } from '../src/lib/socket.ts';
import { useCommand } from '../src/lib/useCommand.ts';

function setup(version: number | undefined) {
  const pending: ((a: CommandAck) => void)[] = [];
  const send = vi.fn(
    (_c: Command) =>
      new Promise<CommandAck>((resolve) => {
        pending.push(resolve);
      }),
  );
  const hook = renderHook((p: { version: number | undefined }) => useCommand(send, p.version), {
    initialProps: { version },
  });
  const cmd = { type: 'thinking.start' } as unknown as Command;
  return { hook, send, pending, cmd };
}

describe('useCommand', () => {
  test('locks a key until the ACK', async () => {
    const { hook, send, pending, cmd } = setup(5);
    let first!: Promise<CommandAck | null>;
    act(() => {
      first = hook.result.current.runAck(cmd, 'n');
    });
    expect(hook.result.current.isBusy('n')).toBe(true);
    let second: CommandAck | null | undefined;
    await act(async () => {
      second = await hook.result.current.runAck(cmd, 'n');
    });
    expect(second).toBeNull();
    // Gleiche Version (z. B. Präsenz-Update): Sperre bleibt.
    hook.rerender({ version: 5 });
    expect(hook.result.current.isBusy('n')).toBe(true);
    await act(async () => {
      pending[0]?.({ ok: true, version: 6 });
      await first;
    });
    expect(hook.result.current.isBusy('n')).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('a newer state releases the lock before the ACK, a late ACK keeps the new lock', async () => {
    const { hook, send, pending, cmd } = setup(5);
    let first!: Promise<CommandAck | null>;
    act(() => {
      first = hook.result.current.runAck(cmd, 'n');
    });
    // Der Server sendet den neuen Zustand vor dem ACK.
    hook.rerender({ version: 6 });
    expect(hook.result.current.isBusy('n')).toBe(false);
    act(() => {
      void hook.result.current.runAck(cmd, 'n');
    });
    expect(send).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending[0]?.({ ok: true, version: 6 });
      await first;
    });
    // Das späte ACK des ersten Kommandos gibt die Sperre des zweiten nicht frei.
    expect(hook.result.current.isBusy('n')).toBe(true);
  });

  test('without a game state only the ACK releases', () => {
    const { hook, cmd } = setup(undefined);
    act(() => {
      void hook.result.current.runAck(cmd, 'n');
    });
    hook.rerender({ version: 1 });
    expect(hook.result.current.isBusy('n')).toBe(true);
  });
});
