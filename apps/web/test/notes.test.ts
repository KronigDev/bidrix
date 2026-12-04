import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { mergeServerNotes, parseLines, useNotes, type NoteItem } from '../src/lib/notes.ts';

const item = (text: string, used = false, id = crypto.randomUUID()): NoteItem => ({ id, text, used });

type Ack = { ok: true } | { ok: false; error: string };
function setup(
  opts: {
    notesIn?: NoteItem[] | null;
    editable?: boolean;
    scope?: string;
    acks?: (() => Promise<Ack>)[];
  } = {},
) {
  const saves: NoteItem[][] = [];
  const acks = opts.acks ?? [];
  const saveNotes = vi.fn((items: NoteItem[]): Promise<Ack> => {
    saves.push(items);
    return acks.shift()?.() ?? Promise.resolve({ ok: true });
  });
  const hook = renderHook(
    (p: { notesIn: NoteItem[] | null; editable: boolean; scope: string }) =>
      useNotes('r1', { ...p, saveNotes }),
    {
      initialProps: {
        notesIn: opts.notesIn ?? null,
        editable: opts.editable ?? true,
        scope: opts.scope ?? 'g1:1',
      },
    },
  );
  return { ...hook, saves, saveNotes };
}

describe('private notes', () => {
  test('multi paste splits lines, trims, drops blanks and duplicates, caps at 200 chars', () => {
    const long = 'x'.repeat(250);
    expect(parseLines(' Rot \n\nGrün\r\nrot\nBlau\tGelb\n' + long, [item('Blau')])).toEqual([
      'Rot',
      'Grün',
      'Gelb',
      'x'.repeat(200),
    ]);
  });

  test('notes survive reload from sessionStorage and are autosaved debounced', async () => {
    vi.useFakeTimers();
    const first = setup();
    act(() => {
      first.result.current.add('Rot');
      first.result.current.add('Grün');
    });
    expect(first.saves).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(599));
    expect(first.saves).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(first.saves).toHaveLength(1);
    expect(first.saves[0]?.map((i) => i.text)).toEqual(['Rot', 'Grün']);
    first.unmount();
    const second = setup();
    expect(second.result.current.items.map((i) => i.text)).toEqual(['Rot', 'Grün']);
  });

  test('stored notes of another round are not reused', () => {
    const first = setup({ scope: 'g1:1' });
    act(() => {
      first.result.current.add('Rot');
    });
    first.unmount();
    const second = setup({ scope: 'g1:2' });
    expect(second.result.current.items).toEqual([]);
  });

  test('server notes replace local only when local is empty', () => {
    const a = item('Server');
    const { result, rerender } = setup();
    rerender({ notesIn: [a], editable: true, scope: 'g1:1' });
    expect(result.current.items).toEqual([a]);
    act(() => {
      result.current.add('Lokal');
    });
    rerender({ notesIn: [item('Anders')], editable: true, scope: 'g1:1' });
    expect(result.current.items.map((i) => i.text)).toEqual(['Server', 'Lokal']);
  });

  test('server used flags are merged into local notes', () => {
    const a = item('Rot');
    const b = item('Grün');
    expect(mergeServerNotes([a, b], [{ ...a, used: true }])).toEqual([{ ...a, used: true }, b]);
    expect(mergeServerNotes([], [a])).toEqual([a]);
  });

  test('locked lists only allow toggling used and stop saving on NOTES_LOCKED', async () => {
    vi.useFakeTimers();
    const a = item('Rot');
    const { result, rerender, saveNotes } = setup({ notesIn: [a] });
    rerender({ notesIn: [a], editable: false, scope: 'g1:1' });
    expect(result.current.locked).toBe(true);
    act(() => {
      result.current.add('Neu');
      result.current.remove(a.id);
    });
    expect(result.current.items).toEqual([a]);
    act(() => {
      result.current.toggleUsed(a.id);
    });
    expect(result.current.items[0]?.used).toBe(true);
    saveNotes.mockImplementation(() => Promise.resolve({ ok: false, error: 'NOTES_LOCKED' } as never));
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(saveNotes).toHaveBeenCalledTimes(1);
  });

  test("a new round does not adopt the previous round's server notes", () => {
    const old = [item('Rom')];
    const h = setup({ notesIn: old, scope: 'g1:1' });
    expect(h.result.current.items.map((i) => i.text)).toEqual(['Rom']);
    h.rerender({ notesIn: old, editable: true, scope: 'g1:2' });
    expect(h.result.current.items).toEqual([]);
  });

  test('after reconnect local notes the server lacks are saved again', async () => {
    vi.useFakeTimers();
    const h = setup({ scope: 'g1:7' });
    act(() => {
      h.result.current.add('Offline-Eintrag');
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const before = h.saves.length;
    h.rerender({ notesIn: [], editable: true, scope: 'g1:7' });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.saves.length).toBe(before + 1);
    expect(h.saves.at(-1)?.map((i) => i.text)).toEqual(['Offline-Eintrag']);
    vi.useRealTimers();
  });

  test('a list emptied by the player is not refilled from the server', () => {
    const h = setup({ scope: 'g1:8' });
    act(() => {
      h.result.current.add('Alt');
    });
    const id = h.result.current.items[0]?.id ?? '';
    act(() => {
      h.result.current.remove(id);
    });
    h.rerender({ notesIn: [item('Alt')], editable: true, scope: 'g1:8' });
    expect(h.result.current.items).toEqual([]);
  });

  test('flush saves pending edits immediately (before thinking is ended)', async () => {
    vi.useFakeTimers();
    const h = setup({ scope: 'g1:9' });
    act(() => {
      h.result.current.add('Eilig');
    });
    expect(h.saves).toHaveLength(0);
    await act(() => h.result.current.flush());
    expect(h.saves.at(-1)?.map((i) => i.text)).toEqual(['Eilig']);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.saves).toHaveLength(1);
    vi.useRealTimers();
  });

  test('a failed save is retried and flush reports the failure', async () => {
    vi.useFakeTimers();
    const h = setup({ acks: [() => Promise.resolve({ ok: false, error: 'TIMEOUT' })] });
    act(() => {
      h.result.current.add('Wichtig');
    });
    expect(await act(() => h.result.current.flush())).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(h.saves).toHaveLength(2);
    expect(h.saves.at(-1)?.map((i) => i.text)).toEqual(['Wichtig']);
    vi.useRealTimers();
  });

  test('flush waits for a save already in flight and saves newer edits', async () => {
    vi.useFakeTimers();
    let release: (a: Ack) => void = () => undefined;
    const h = setup({ acks: [() => new Promise<Ack>((r) => (release = r))] });
    act(() => {
      h.result.current.add('Erst');
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(h.saves).toHaveLength(1);
    act(() => {
      h.result.current.add('Dann');
    });
    let done = false;
    const p = h.result.current.flush().then((ok) => {
      done = true;
      return ok;
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(done).toBe(false);
    release({ ok: true });
    expect(await act(() => p)).toBe(true);
    expect(h.saves.at(-1)?.map((i) => i.text)).toEqual(['Erst', 'Dann']);
    vi.useRealTimers();
  });

  test('reorder, update and remove', () => {
    const { result } = setup();
    act(() => {
      result.current.addMany('A\nB\nC');
    });
    act(() => {
      result.current.reorder(0, 2);
    });
    expect(result.current.items.map((i) => i.text)).toEqual(['B', 'C', 'A']);
    const id = result.current.items[0]?.id ?? '';
    act(() => {
      result.current.update(id, '  Bee ');
    });
    expect(result.current.items[0]?.text).toBe('Bee');
    act(() => {
      result.current.remove(id);
    });
    expect(result.current.items.map((i) => i.text)).toEqual(['C', 'A']);
  });
});
