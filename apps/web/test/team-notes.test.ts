import type { TeamNotesAck, TeamNotesOpPayload, TeamNotesState } from '@bidrix/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { useTeamNotesApi } from '../src/features/player/TeamNotes.tsx';
import {
  EMPTY_TEAM_NOTES,
  displayItems,
  enqueue,
  receiveState,
  scopeTo,
  settle,
  TeamNotesStore,
} from '../src/lib/team-notes.ts';

const G = 'g1';
const T1 = '7e1a0000-0000-4000-8000-000000000001';
const T2 = '7e1a0000-0000-4000-8000-000000000002';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, text: string, used = false, by = 'p2') => ({
  id: id(n),
  text,
  used,
  byPlayerId: by,
});
const state = (teamId: string, version: number, items: TeamNotesState['items']): TeamNotesState => ({
  teamId,
  version,
  items,
});

describe('team notes model', () => {
  test('keeps only the highest version per team (out-of-order states)', () => {
    let m = scopeTo(EMPTY_TEAM_NOTES, G, T1);
    m = receiveState(m, state(T1, 3, [item(1, 'Rot'), item(2, 'Blau')]));
    m = receiveState(m, state(T1, 2, [item(1, 'Rot')]));
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Rot', 'Blau']);
    m = receiveState(m, state(T1, 3, []));
    expect(displayItems(m, 'p1')).toHaveLength(2);
    m = receiveState(m, state(T1, 4, [item(2, 'Blau')]));
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Blau']);
  });

  test('drops states of a team that is not the current side', () => {
    let m = scopeTo(EMPTY_TEAM_NOTES, G, T1);
    m = receiveState(m, state(T2, 9, [item(5, 'Geheim')]));
    expect(displayItems(m, 'p1')).toEqual([]);
    expect(m.base).toBeNull();
    // Kein Team (Einzelmodus, ohne Teamliste): nichts wird übernommen.
    const solo = receiveState(scopeTo(EMPTY_TEAM_NOTES, G, null), state(T1, 1, [item(1, 'Rot')]));
    expect(displayItems(solo, 'p1')).toEqual([]);
  });

  test('optimistic ops show at once and are replaced by the server state', () => {
    let m = receiveState(scopeTo(EMPTY_TEAM_NOTES, G, T1), state(T1, 1, [item(1, 'Rot')]));
    m = enqueue(m, { opId: 1, op: { kind: 'add', id: id(2), text: 'Gelb' } });
    m = enqueue(m, { opId: 2, op: { kind: 'toggleUsed', id: id(1) }, used: true });
    expect(displayItems(m, 'p1')).toEqual([item(1, 'Rot', true), item(2, 'Gelb', false, 'p1')]);
    // Ein fremder Stand dazwischen (höhere Version, enthält schon das eigene „add“): nichts doppelt.
    m = receiveState(m, state(T1, 2, [item(1, 'Rot'), item(2, 'Gelb', false, 'p1'), item(3, 'Grün')]));
    expect(displayItems(m, 'p1').map((i) => [i.text, i.used])).toEqual([
      ['Rot', true],
      ['Gelb', false],
      ['Grün', false],
    ]);
    m = settle(m, 1, state(T1, 2, [item(1, 'Rot'), item(2, 'Gelb', false, 'p1'), item(3, 'Grün')]));
    m = settle(m, 2, state(T1, 3, [item(1, 'Rot', true), item(2, 'Gelb', false, 'p1'), item(3, 'Grün')]));
    expect(m.queue).toEqual([]);
    expect(m.base?.version).toBe(3);
    expect(displayItems(m, 'p1').map((i) => i.used)).toEqual([true, false, false]);
  });

  test('an error ack rolls the op back', () => {
    let m = receiveState(scopeTo(EMPTY_TEAM_NOTES, G, T1), state(T1, 1, [item(1, 'Rot'), item(2, 'Blau')]));
    m = enqueue(m, { opId: 1, op: { kind: 'remove', id: id(1) } });
    m = enqueue(m, { opId: 2, op: { kind: 'move', id: id(2), toIndex: 0 } });
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Blau']);
    m = settle(m, 1, null);
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Blau', 'Rot']);
    m = settle(m, 2, null);
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Rot', 'Blau']);
  });

  test('a team change clears the list and pending ops; the new team state is applied', () => {
    let m = receiveState(scopeTo(EMPTY_TEAM_NOTES, G, T1), state(T1, 5, [item(1, 'Rot')]));
    m = enqueue(m, { opId: 1, op: { kind: 'add', id: id(2), text: 'Gelb' } });
    m = scopeTo(m, G, T2);
    expect(displayItems(m, 'p1')).toEqual([]);
    expect(m.queue).toEqual([]);
    // Bestätigung der alten Operation kommt zu spät: der alte Teamstand wird nicht übernommen.
    m = settle(m, 1, state(T1, 6, [item(1, 'Rot'), item(2, 'Gelb')]));
    expect(displayItems(m, 'p1')).toEqual([]);
    m = receiveState(m, state(T2, 2, [item(7, 'Lila')]));
    expect(displayItems(m, 'p1').map((i) => i.text)).toEqual(['Lila']);
  });

  test('a new game in the same room starts again at version 0', () => {
    let m = receiveState(scopeTo(EMPTY_TEAM_NOTES, G, T1), state(T1, 8, [item(1, 'Rot')]));
    m = scopeTo(m, 'g2', T1);
    m = receiveState(m, state(T1, 0, []));
    expect(m.base?.version).toBe(0);
    expect(displayItems(m, 'p1')).toEqual([]);
  });
});

describe('team notes store', () => {
  function setup() {
    const sent: TeamNotesOpPayload[] = [];
    const replies: ((ack: TeamNotesAck) => void)[] = [];
    const store = new TeamNotesStore(
      (p) =>
        new Promise<TeamNotesAck>((resolve) => {
          sent.push(p);
          replies.push(resolve);
        }),
    );
    store.setPlayer('p1');
    store.scope(G, T1);
    store.receive(state(T1, 1, [item(1, 'Rot')]));
    return { store, sent, replies };
  }

  test('sends the op with the team id and shows it optimistically', async () => {
    const { store, sent, replies } = setup();
    const done = store.apply({ kind: 'add', id: id(2), text: 'Gelb' });
    expect(sent).toEqual([{ teamId: T1, op: { kind: 'add', id: id(2), text: 'Gelb' } }]);
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Rot', 'Gelb']);
    expect(store.getSnapshot().pending).toBe(1);
    replies[0]?.({ ok: true, state: state(T1, 2, [item(1, 'Rot'), item(2, 'Gelb', false, 'p1')]) });
    expect(await done).toEqual(expect.objectContaining({ ok: true }));
    expect(store.getSnapshot()).toMatchObject({ version: 2, pending: 0 });
  });

  test('rolls back on an error ack and reports it', async () => {
    const { store, replies } = setup();
    const done = store.apply({ kind: 'edit', id: id(1), text: 'Karmin' });
    expect(store.getSnapshot().items[0]?.text).toBe('Karmin');
    replies[0]?.({ ok: false, error: 'NOTES_LOCKED' });
    expect(await done).toEqual({ ok: false, error: 'NOTES_LOCKED' });
    expect(store.getSnapshot().items[0]?.text).toBe('Rot');
  });

  test('toggle keeps its target value even if a newer state already contains it', async () => {
    const { store, replies } = setup();
    const done = store.apply({ kind: 'toggleUsed', id: id(1) });
    store.receive(state(T1, 2, [item(1, 'Rot', true)]));
    expect(store.getSnapshot().items[0]?.used).toBe(true);
    replies[0]?.({ ok: true, state: state(T1, 2, [item(1, 'Rot', true)]) });
    await done;
    expect(store.getSnapshot().items[0]?.used).toBe(true);
  });

  test('without a team nothing is sent', async () => {
    const { store, sent } = setup();
    store.scope(G, null);
    expect(await store.apply({ kind: 'remove', id: id(1) })).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(sent).toEqual([]);
    expect(store.getSnapshot()).toMatchObject({ teamId: null, items: [] });
  });

  test('notifies subscribers and keeps a stable snapshot between changes', () => {
    const { store } = setup();
    let calls = 0;
    const off = store.subscribe(() => {
      calls++;
    });
    const a = store.getSnapshot();
    expect(store.getSnapshot()).toBe(a);
    store.receive(state(T2, 4, []));
    expect(calls).toBe(0);
    store.receive(state(T1, 3, []));
    expect(calls).toBe(1);
    off();
  });

  test('an op meant for the old team is dropped after a team change', async () => {
    const { store, sent } = setup();
    store.scope(G, T2);
    store.receive(state(T2, 1, [item(5, 'Blau')]));
    expect(await store.apply({ kind: 'add', id: id(9), text: 'Gelb' }, T1)).toBeNull();
    expect(sent).toEqual([]);
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Blau']);
  });

  test('a timed-out op leaves the queue (the broadcast brings the real state)', async () => {
    const { store, replies } = setup();
    const done = store.apply({ kind: 'add', id: id(2), text: 'Gelb' });
    replies[0]?.({ ok: false, error: 'TIMEOUT' });
    await done;
    expect(store.getSnapshot()).toMatchObject({ pending: 0, version: 1 });
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Rot']);
    // Der Server hatte sie doch angenommen: der Broadcast an alle (auch den Absender) zeigt sie.
    store.receive(state(T1, 2, [item(1, 'Rot'), item(2, 'Gelb', false, 'p1')]));
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Rot', 'Gelb']);
  });

  test('a newer state from someone else that lacks the pending op still shows it', async () => {
    const { store, replies } = setup();
    const done = store.apply({ kind: 'add', id: id(2), text: 'Gelb' });
    store.receive(state(T1, 2, [item(1, 'Rot'), item(3, 'Grün')]));
    expect(store.getSnapshot()).toMatchObject({ version: 2, pending: 1 });
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Rot', 'Grün', 'Gelb']);
    replies[0]?.({
      ok: true,
      state: state(T1, 3, [item(1, 'Rot'), item(3, 'Grün'), item(2, 'Gelb', false, 'p1')]),
    });
    await done;
    expect(store.getSnapshot()).toMatchObject({ version: 3, pending: 0 });
    expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Rot', 'Grün', 'Gelb']);
  });
});

describe('team notes api (queued ops)', () => {
  test('ops queued before a team change never reach the new team', async () => {
    const sent: TeamNotesOpPayload[] = [];
    const store = new TeamNotesStore((p) => {
      sent.push(p);
      return Promise.resolve({ ok: true, state: state(p.teamId ?? T1, sent.length + 1, []) });
    });
    store.setPlayer('p1');
    store.scope(G, T1);
    const { result } = renderHook(() => useTeamNotesApi(store, { editable: true, canToggle: true }));
    act(() => {
      result.current.add('Eins');
      result.current.add('Zwei');
      result.current.add('Drei');
    });
    // Die erste geht sofort raus, die übrigen warten im Abstand – dann wechselt der Spieler das Team.
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    act(() => {
      store.scope(G, T2);
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(sent.map((p) => p.teamId)).toEqual([T1]);
  });

  test('retries once after RATE_LIMITED', async () => {
    const sent: TeamNotesOpPayload[] = [];
    const store = new TeamNotesStore((p) => {
      sent.push(p);
      return Promise.resolve(
        sent.length === 1
          ? { ok: false, error: 'RATE_LIMITED' }
          : { ok: true, state: state(T1, 2, [item(2, 'Eins', false, 'p1')]) },
      );
    });
    store.setPlayer('p1');
    store.scope(G, T1);
    const { result } = renderHook(() => useTeamNotesApi(store, { editable: true, canToggle: true }));
    act(() => {
      result.current.add('Eins');
    });
    await waitFor(
      () => {
        expect(sent).toHaveLength(2);
      },
      { timeout: 2500 },
    );
    expect(sent[1]?.teamId).toBe(T1);
    await waitFor(() => {
      expect(store.getSnapshot().items.map((i) => i.text)).toEqual(['Eins']);
    });
  });
});
