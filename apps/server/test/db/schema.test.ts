import { MAX_TEAM_NOTE_ITEMS, TEAM_COLORS } from '@bidrix/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../helpers/db.ts';

let t: TestDatabase;
let q: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
beforeAll(async () => {
  t = await createTestDatabase();
  q = (sql, params) => t.db.pool.query(sql, params);
});
afterAll(async () => {
  await t.drop();
});

async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

let seq = 0;
async function room(): Promise<string> {
  seq += 1;
  const u = await q(
    "INSERT INTO bidrix.users (username, username_lower, password_hash, role) VALUES ($1, $1, 'hash', 'moderator') RETURNING id",
    [`host${seq}`],
  );
  const r = await q(
    `INSERT INTO bidrix.rooms (code, name, host_user_id, config, status, spectator_token, display_token)
     VALUES ($1, 'Raum', $2, '{}', 'open', md5(random()::text), md5(random()::text)) RETURNING id`,
    [`R${String(seq).padStart(5, '0')}`, u.rows[0]?.id],
  );
  return r.rows[0]?.id as string;
}

async function game(roomId: string): Promise<string> {
  const r = await q(
    "INSERT INTO bidrix.game_sessions (room_id, state, version, status) VALUES ($1, '{}', 0, 'active') RETURNING id",
    [roomId],
  );
  return r.rows[0]?.id as string;
}

function team(roomId: string, name: string, position: number, color: string = TEAM_COLORS[0]) {
  return q(
    'INSERT INTO bidrix.room_teams (room_id, name, color, position) VALUES ($1, $2, $3, $4) RETURNING id',
    [roomId, name, color, position],
  );
}

function notes(n: number): string {
  return JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: String(i), text: 'x', checked: false })));
}

describe('teams', () => {
  test('team names are unique per room case-insensitively', async () => {
    const r = await room();
    await team(r, 'Team Rot', 0);
    expect(await code(team(r, 'team rot', 1))).toBe('23505');
    expect(await code(team(await room(), 'Team Rot', 0))).toBeUndefined();
  });

  test('team positions are unique per room', async () => {
    const r = await room();
    await team(r, 'A', 0);
    expect(await code(team(r, 'B', 0))).toBe('23505');
  });

  test('team colors are restricted to TEAM_COLORS', async () => {
    const r = await room();
    for (const [i, c] of TEAM_COLORS.entries()) await team(r, `T${i}`, i, c);
    expect(await code(team(r, 'X', 99, 'pink'))).toBe('23514');
  });

  test('deleting a team unassigns its participants', async () => {
    const r = await room();
    const tm = (await team(r, 'A', 0)).rows[0]?.id;
    const p = await q(
      "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, token_hash, team_id) VALUES ($1, 'P', 's', '\\x10', $2) RETURNING id",
      [r, tm],
    );
    await q('DELETE FROM bidrix.room_teams WHERE id = $1', [tm]);
    const left = await q('SELECT team_id FROM bidrix.room_participants WHERE id = $1', [p.rows[0]?.id]);
    expect(left.rows[0]?.team_id).toBeNull();
  });
});

describe('participants', () => {
  test('device participants default to kind device and need a token', async () => {
    const r = await room();
    const p = await q(
      "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, token_hash) VALUES ($1, 'D', 's', '\\x11') RETURNING kind",
      [r],
    );
    expect(p.rows[0]?.kind).toBe('device');
    expect(
      await code(
        q("INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed) VALUES ($1, 'E', 's')", [
          r,
        ]),
      ),
    ).toBe('23514');
  });

  test('host-managed participants have no token', async () => {
    const r = await room();
    expect(
      await code(
        q(
          "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, kind) VALUES ($1, 'Gast', 's', 'host_managed')",
          [r],
        ),
      ),
    ).toBeUndefined();
    expect(
      await code(
        q(
          "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, kind, token_hash) VALUES ($1, 'Gast2', 's', 'host_managed', '\\x12')",
          [r],
        ),
      ),
    ).toBe('23514');
  });

  test('unknown participant kinds are rejected', async () => {
    const r = await room();
    expect(
      await code(
        q(
          "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, kind, token_hash) VALUES ($1, 'X', 's', 'bot', '\\x13')",
          [r],
        ),
      ),
    ).toBe('23514');
  });
});

describe('team notes', () => {
  test(`team notes are capped at ${MAX_TEAM_NOTE_ITEMS} items`, async () => {
    const r = await room();
    const g = await game(r);
    const tm = (await team(r, 'A', 0)).rows[0]?.id;
    const ins = (n: number) =>
      q('INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, $3)', [tm, g, notes(n)]);
    expect(await code(ins(MAX_TEAM_NOTE_ITEMS + 1))).toBe('23514');
    expect(await code(ins(MAX_TEAM_NOTE_ITEMS))).toBeUndefined();
    expect(await code(ins(0))).toBe('23505');
  });

  test('team notes must be an array with a non-negative version', async () => {
    const r = await room();
    const g = await game(r);
    const tm = (await team(r, 'A', 0)).rows[0]?.id;
    expect(
      await code(q("INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, '{}')", [tm, g])),
    ).toBe('23514');
    expect(
      await code(
        q("INSERT INTO bidrix.team_notes (team_id, game_id, items, version) VALUES ($1, $2, '[]', -1)", [
          tm,
          g,
        ]),
      ),
    ).toBe('23514');
  });

  test('deleting the room cascades teams and team notes', async () => {
    const r = await room();
    const g = await game(r);
    const tm = (await team(r, 'A', 0)).rows[0]?.id;
    await q("INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, '[]')", [tm, g]);
    await q('DELETE FROM bidrix.rooms WHERE id = $1', [r]);
    const left = await q('SELECT count(*)::int AS n FROM bidrix.team_notes WHERE team_id = $1', [tm]);
    expect(left.rows[0]?.n).toBe(0);
  });

  test('deleting a team cascades only its own team notes', async () => {
    const r = await room();
    const g = await game(r);
    const a = (await team(r, 'A', 0)).rows[0]?.id;
    const b = (await team(r, 'B', 1)).rows[0]?.id;
    for (const tm of [a, b])
      await q("INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, '[]')", [tm, g]);
    await q('DELETE FROM bidrix.room_teams WHERE id = $1', [a]);
    const left = await q('SELECT team_id FROM bidrix.team_notes WHERE game_id = $1', [g]);
    expect(left.rows.map((x) => x.team_id)).toEqual([b]);
  });

  test('deleting a game cascades its team notes and bids', async () => {
    const r = await room();
    const g = await game(r);
    const tm = (await team(r, 'A', 0)).rows[0]?.id;
    await q("INSERT INTO bidrix.team_notes (team_id, game_id, items) VALUES ($1, $2, '[]')", [tm, g]);
    await q(
      "INSERT INTO bidrix.bids (game_id, round_index, side_id, amount, source) VALUES ($1, 0, $2, 3, 'host')",
      [g, tm],
    );
    await q('DELETE FROM bidrix.game_sessions WHERE id = $1', [g]);
    const notesLeft = await q('SELECT count(*)::int AS n FROM bidrix.team_notes WHERE game_id = $1', [g]);
    const bidsLeft = await q('SELECT count(*)::int AS n FROM bidrix.bids WHERE game_id = $1', [g]);
    expect(notesLeft.rows[0]?.n).toBe(0);
    expect(bidsLeft.rows[0]?.n).toBe(0);
    // Das Team selbst bleibt am Raum.
    expect((await q('SELECT 1 FROM bidrix.room_teams WHERE id = $1', [tm])).rows).toHaveLength(1);
  });
});

describe('bids', () => {
  const bid = (g: string, amount: number | null, source = 'player') =>
    q(
      'INSERT INTO bidrix.bids (game_id, round_index, side_id, amount, source) VALUES ($1, 0, gen_random_uuid(), $2, $3)',
      [g, amount, source],
    );

  test('bid amounts are null (pass) or between 1 and 1000', async () => {
    const g = await game(await room());
    expect(await code(bid(g, null))).toBeUndefined();
    expect(await code(bid(g, 1))).toBeUndefined();
    expect(await code(bid(g, 1000))).toBeUndefined();
    expect(await code(bid(g, 0))).toBe('23514');
    expect(await code(bid(g, 1001))).toBe('23514');
  });

  test('bid sources are restricted', async () => {
    const g = await game(await room());
    expect(await code(bid(g, 5, 'host'))).toBeUndefined();
    expect(await code(bid(g, 5, 'system'))).toBe('23514');
  });
});

describe('side-based scoring', () => {
  const tx = (g: string, reason: string) =>
    q(
      'INSERT INTO bidrix.score_transactions (game_id, side_id, delta, reason) VALUES ($1, gen_random_uuid(), 5, $2)',
      [g, reason],
    );

  test('score transactions accept the engine reasons and reject unknown ones', async () => {
    const g = await game(await room());
    for (const r of ['bid_success', 'bid_failure', 'adjust', 'undo', 'round_repeat']) {
      expect(await code(tx(g, r))).toBeUndefined();
    }
    expect(await code(tx(g, 'correct'))).toBe('23514');
    expect(await code(tx(g, 'bogus'))).toBe('23514');
  });

  test('answer attempt verdicts are restricted', async () => {
    const g = await game(await room());
    const at = (id: string, verdict: string) =>
      q(
        "INSERT INTO bidrix.answer_attempts (id, game_id, side_id, round_index, text, source, verdict, at) VALUES ($1, $2, gen_random_uuid(), 0, 'x', 'host', $3, now())",
        [id, g, verdict],
      );
    for (const v of ['pending', 'correct', 'wrong', 'duplicate']) {
      expect(await code(at(`a-${v}`, v))).toBeUndefined();
    }
    expect(await code(at('a-pass', 'pass'))).toBe('23514');
    expect(await code(at('a-timeout', 'timeout'))).toBe('23514');
  });
});
