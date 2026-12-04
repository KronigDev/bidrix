import { randomUUID } from 'node:crypto';
import { MAX_TEAM_NOTE_ITEMS } from '@bidrix/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { NotesService } from '../src/game/notes.ts';
import { TeamNotesService } from '../src/game/team-notes.ts';
import { fakeClock, type Clock } from './helpers/app.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { answerId, table, world, type Table, type World } from './helpers/table.ts';

let t: TestDatabase;
let clock: Clock;
let w: World;
let notes: TeamNotesService;

beforeAll(async () => {
  t = await createTestDatabase();
  clock = fakeClock();
  w = await world(t, clock);
  notes = new TeamNotesService({ db: t.db.db });
});
afterAll(async () => {
  await t.drop();
});

/** Anna und Cem in Team 1, Ben in Team 2. */
async function thinking(config: Record<string, unknown> = {}): Promise<Table & { gameId: string }> {
  const tb = await table(w, config, ['Anna', 'Ben', 'Cem']);
  await w.games.startGame(tb.roomId);
  await tb.host({ type: 'round.intro' });
  await tb.host({ type: 'thinking.start' });
  return { ...tb, gameId: (await tb.state()).id };
}

const add = (text: string, afterId?: string) => ({
  kind: 'add' as const,
  id: randomUUID(),
  text,
  ...(afterId ? { afterId } : {}),
});

describe('team notes', () => {
  test('members add, edit, move, toggle and remove items; every change raises the version', async () => {
    const tb = await thinking();
    const [anna, , cem] = tb.players;
    const team1 = tb.teams[0] ?? '';
    const a = add('Rot');
    const b = add('Blau');
    expect(await notes.apply(tb.gameId, team1, anna ?? '', a)).toEqual({
      ok: true,
      state: { teamId: team1, version: 1, items: [{ id: a.id, text: 'Rot', used: false, byPlayerId: anna }] },
    });
    await notes.apply(tb.gameId, team1, cem ?? '', b);
    const c = add('Gelb', a.id);
    await notes.apply(tb.gameId, team1, cem ?? '', c);
    await notes.apply(tb.gameId, team1, anna ?? '', { kind: 'edit', id: b.id, text: 'Grün' });
    await notes.apply(tb.gameId, team1, anna ?? '', { kind: 'move', id: b.id, toIndex: 0 });
    const r = await notes.apply(tb.gameId, team1, cem ?? '', { kind: 'toggleUsed', id: a.id });
    expect(r).toMatchObject({ ok: true, state: { version: 6 } });
    if (!r.ok) throw new Error('apply failed');
    expect(r.state.items.map((i) => [i.text, i.used, i.byPlayerId])).toEqual([
      ['Grün', false, cem],
      ['Rot', true, anna],
      ['Gelb', false, cem],
    ]);
    const removed = await notes.apply(tb.gameId, team1, anna ?? '', { kind: 'remove', id: c.id });
    expect(removed).toMatchObject({ ok: true, state: { version: 7 } });
    // Erneutes Entfernen ist folgenlos (gleichzeitige Löschungen), die Version bleibt.
    expect(await notes.apply(tb.gameId, team1, cem ?? '', { kind: 'remove', id: c.id })).toMatchObject({
      ok: true,
      state: { version: 7 },
    });
    expect(await notes.get(tb.gameId, team1, cem ?? '')).toEqual(removed);
  });

  test('only members of the team (by the current game state) can read or write', async () => {
    const tb = await thinking();
    const [anna, ben] = tb.players;
    const [team1, team2] = tb.teams;
    expect(await notes.apply(tb.gameId, team1 ?? '', ben ?? '', add('x'))).toEqual({
      ok: false,
      error: 'FORBIDDEN',
    });
    expect(await notes.get(tb.gameId, team1 ?? '', ben ?? '')).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await notes.apply(tb.gameId, randomUUID(), anna ?? '', add('x'))).toEqual({
      ok: false,
      error: 'NOT_FOUND',
    });
    expect(await notes.apply(randomUUID(), team1 ?? '', anna ?? '', add('x'))).toEqual({
      ok: false,
      error: 'NOT_FOUND',
    });

    // Teamwechsel im laufenden Spiel: Zugriff auf die alte Liste endet sofort, die neue ist offen.
    await notes.apply(tb.gameId, team1 ?? '', anna ?? '', add('geheim'));
    const r = await tb.host({ type: 'team.assign', playerId: anna ?? '', teamId: team2 ?? '' });
    expect(r).toMatchObject({ ok: true });
    expect(await notes.apply(tb.gameId, team1 ?? '', anna ?? '', add('y'))).toEqual({
      ok: false,
      error: 'FORBIDDEN',
    });
    expect(await notes.get(tb.gameId, team1 ?? '', anna ?? '')).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await notes.apply(tb.gameId, team2 ?? '', anna ?? '', add('neu'))).toMatchObject({ ok: true });
  });

  test('locked in the lobby, in solo mode and with private-only lists', async () => {
    const lobby = await table(w);
    const lobbyGame = (await lobby.state()).id;
    expect(await notes.apply(lobbyGame, lobby.teams[0] ?? '', lobby.players[0] ?? '', add('x'))).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });

    const solo = await table(w, { teamMode: 'solo' });
    await w.games.startGame(solo.roomId);
    await solo.host({ type: 'round.intro' });
    const soloState = await solo.state();
    const me = solo.players[0] ?? '';
    // Im Einzelmodus ist die Seite der Spieler selbst; eine Teamliste gibt es nicht.
    expect(await notes.apply(soloState.id, me, me, add('x'))).toEqual({ ok: false, error: 'FORBIDDEN' });

    const privateOnly = await thinking({ listMode: 'private_only' });
    expect(
      await notes.apply(
        privateOnly.gameId,
        privateOnly.teams[0] ?? '',
        privateOnly.players[0] ?? '',
        add('x'),
      ),
    ).toEqual({ ok: false, error: 'FORBIDDEN' });
  });

  test('after thinking a locked list only allows ticking items off', async () => {
    const tb = await thinking({ lockNotesAfterThinking: true });
    const anna = tb.players[0] ?? '';
    const team1 = tb.teams[0] ?? '';
    const a = add('Rot');
    await notes.apply(tb.gameId, team1, anna, a);
    await tb.host({ type: 'thinking.end' });
    expect(await notes.apply(tb.gameId, team1, anna, add('neu'))).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
    expect(await notes.apply(tb.gameId, team1, anna, { kind: 'edit', id: a.id, text: 'x' })).toEqual({
      ok: false,
      error: 'NOTES_LOCKED',
    });
    expect(await notes.apply(tb.gameId, team1, anna, { kind: 'toggleUsed', id: a.id })).toMatchObject({
      ok: true,
      state: { items: [{ id: a.id, used: true }] },
    });
  });

  test('a proof from the team list ticks the item off; a new round empties the list', async () => {
    const tb = await thinking({ lockNotesAfterThinking: false });
    const anna = tb.players[0] ?? '';
    const team1 = tb.teams[0] ?? '';
    const a = add('Rot');
    await notes.apply(tb.gameId, team1, anna, a);
    await tb.host({ type: 'thinking.end' });
    await tb.host({ type: 'bid.award', sideId: team1, amount: 2 });
    expect(await tb.player(anna, { type: 'proof.submit', text: 'Rot', noteItemId: a.id })).toMatchObject({
      ok: true,
    });
    let s = await tb.state();
    await tb.host({
      type: 'proof.judge',
      attemptId: s.round?.proving?.attempts[0]?.id ?? '',
      verdict: 'correct',
      answerId: answerId(s, 'Rot'),
    });
    const ticked = await notes.get(tb.gameId, team1, anna);
    expect(ticked).toMatchObject({ ok: true, state: { version: 2, items: [{ id: a.id, used: true }] } });

    await tb.host({ type: 'proof.end', result: 'failure' });
    for (const type of ['standings.show', 'round.next', 'round.intro'] as const) await tb.host({ type });
    s = await tb.state();
    expect(s.phase).toBe('round_intro');
    expect(await notes.get(tb.gameId, team1, anna)).toEqual({
      ok: true,
      state: { teamId: team1, version: 3, items: [] },
    });
  });

  test('pausing and resuming during the round intro keeps private and team lists; the next round empties them', async () => {
    const tb = await table(w, {}, ['Anna', 'Ben']);
    await w.games.startGame(tb.roomId);
    await tb.host({ type: 'round.intro' });
    const gameId = (await tb.state()).id;
    const anna = tb.players[0] ?? '';
    const team1 = tb.teams[0] ?? '';
    const priv = new NotesService({ db: t.db.db, games: w.games });
    await tb.host({ type: 'game.pause' });
    const mine = [{ id: randomUUID(), text: 'Privat', used: false }];
    expect(await priv.update(tb.roomId, anna, mine)).toEqual({ ok: true, items: mine });
    const a = add('Team');
    expect(await notes.apply(gameId, team1, anna, a)).toMatchObject({ ok: true });
    await tb.host({ type: 'game.resume' });
    expect((await tb.state()).phase).toBe('round_intro');
    expect(await priv.get(tb.roomId, anna)).toEqual(mine);
    expect(await notes.get(gameId, team1, anna)).toMatchObject({
      ok: true,
      state: { items: [{ id: a.id }] },
    });

    for (const type of ['round.skip', 'round.intro'] as const) await tb.host({ type });
    expect((await tb.state()).phase).toBe('round_intro');
    expect(await priv.get(tb.roomId, anna)).toEqual([]);
    expect(await notes.get(gameId, team1, anna)).toMatchObject({ ok: true, state: { items: [] } });
  });

  test('invalid operations and the 300 item limit', async () => {
    const tb = await thinking();
    const anna = tb.players[0] ?? '';
    const team1 = tb.teams[0] ?? '';
    for (const op of [
      { kind: 'add', id: 'nope', text: 'x' },
      { kind: 'add', id: randomUUID(), text: '' },
      { kind: 'add', id: randomUUID(), text: 'x'.repeat(121) },
      { kind: 'rename', id: randomUUID() },
      { kind: 'add', id: randomUUID(), text: 'x', extra: 1 },
    ]) {
      expect(await notes.apply(tb.gameId, team1, anna, op)).toEqual({ ok: false, error: 'INVALID_PAYLOAD' });
    }
    expect(await notes.apply(tb.gameId, team1, anna, { kind: 'edit', id: randomUUID(), text: 'x' })).toEqual({
      ok: false,
      error: 'NOT_FOUND',
    });
    const a = add('doppelt');
    await notes.apply(tb.gameId, team1, anna, a);
    expect(await notes.apply(tb.gameId, team1, anna, a)).toEqual({ ok: false, error: 'INVALID_PAYLOAD' });

    const items = Array.from({ length: MAX_TEAM_NOTE_ITEMS }, (_, i) => ({
      id: randomUUID(),
      text: `E${String(i)}`,
      used: false,
      byPlayerId: anna,
    }));
    await t.db.pool.query('UPDATE bidrix.team_notes SET items = $1 WHERE team_id = $2 AND game_id = $3', [
      JSON.stringify(items),
      team1,
      tb.gameId,
    ]);
    expect(await notes.apply(tb.gameId, team1, anna, add('zu viel'))).toEqual({
      ok: false,
      error: 'NOTES_FULL',
    });
    expect(
      await notes.apply(tb.gameId, team1, anna, { kind: 'remove', id: items[0]?.id ?? '' }),
    ).toMatchObject({
      ok: true,
    });
    expect(await notes.apply(tb.gameId, team1, anna, add('passt'))).toMatchObject({ ok: true });
  });

  test('simultaneous operations of two members are serialized; none is lost', async () => {
    const tb = await thinking();
    const [anna, , cem] = tb.players;
    const team1 = tb.teams[0] ?? '';
    const ops = Array.from({ length: 10 }, (_, i) => add(`Begriff ${String(i)}`));
    const results = await Promise.all(
      ops.map((op, i) => notes.apply(tb.gameId, team1, (i % 2 === 0 ? anna : cem) ?? '', op)),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    const versions = results.map((r) => (r.ok ? r.state.version : -1)).sort((x, y) => x - y);
    expect(versions).toEqual(ops.map((_, i) => i + 1));
    const final = await notes.get(tb.gameId, team1, anna ?? '');
    expect(final.ok && final.state.items.map((i) => i.id).sort()).toEqual(ops.map((o) => o.id).sort());
  });
});
