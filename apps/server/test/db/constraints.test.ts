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

async function user(name: string, role = 'moderator'): Promise<string> {
  const r = await q(
    'INSERT INTO bidrix.users (username, username_lower, password_hash, role) VALUES ($1::varchar, lower($1::varchar), $2, $3) RETURNING id',
    [name, 'hash', role],
  );
  return r.rows[0]?.id as string;
}

async function room(hostId: string, code = 'ABC234'): Promise<string> {
  const r = await q(
    `INSERT INTO bidrix.rooms (code, name, host_user_id, config, status, spectator_token, display_token)
     VALUES ($1, 'Raum', $2, '{}', 'open', md5(random()::text), md5(random()::text)) RETURNING id`,
    [code, hostId],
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

describe('constraints', () => {
  test('usernames are unique case-insensitively', async () => {
    await user('Mia');
    expect(await code(user('mia'))).toBe('23505');
  });

  test('roles are restricted', async () => {
    expect(await code(user('root', 'root'))).toBe('23514');
  });

  test('only one active game per room', async () => {
    const r = await room(await user('host1'), 'QWE234');
    await game(r);
    expect(await code(game(r))).toBe('23505');
  });

  test('active room codes are unique, closed rooms free their code', async () => {
    const h = await user('host2');
    const r = await room(h, 'ZZZ234');
    expect(await code(room(h, 'ZZZ234'))).toBe('23505');
    await q("UPDATE bidrix.rooms SET status = 'closed' WHERE id = $1", [r]);
    expect(await code(room(h, 'ZZZ234'))).toBeUndefined();
  });

  test('private notes are capped at 200 items', async () => {
    const r = await room(await user('host3'), 'NOT234');
    const g = await game(r);
    const p = await q(
      "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, token_hash) VALUES ($1, 'P', 's', '\\x01') RETURNING id",
      [r],
    );
    const items = JSON.stringify(
      Array.from({ length: 201 }, (_, i) => ({ id: String(i), text: 'x', used: false })),
    );
    expect(
      await code(
        q('INSERT INTO bidrix.private_notes (participant_id, game_id, items) VALUES ($1, $2, $3)', [
          p.rows[0]?.id,
          g,
          items,
        ]),
      ),
    ).toBe('23514');
  });

  test('score transactions cannot be zero', async () => {
    const g = await game(await room(await user('host4'), 'SCO234'));
    expect(
      await code(
        q(
          "INSERT INTO bidrix.score_transactions (game_id, player_id, delta, reason) VALUES ($1, gen_random_uuid(), 0, 'adjust')",
          [g],
        ),
      ),
    ).toBe('23514');
  });

  test('duplicate action ids per game are rejected', async () => {
    const g = await game(await room(await user('host5'), 'ACT234'));
    const ins = () =>
      q(
        "INSERT INTO bidrix.game_events (game_id, version, action_id, actor_type, command_type, payload, result) VALUES ($1, 1, '00000000-0000-4000-8000-000000000001', 'host', 'undo', '{}', '{}')",
        [g],
      );
    await ins();
    expect(await code(ins())).toBe('23505');
  });

  test('deleting a room cascades participants, games and notes', async () => {
    const r = await room(await user('host6'), 'DEL234');
    const g = await game(r);
    const p = await q(
      "INSERT INTO bidrix.room_participants (room_id, display_name, avatar_seed, token_hash) VALUES ($1, 'P', 's', '\\x02') RETURNING id",
      [r],
    );
    await q("INSERT INTO bidrix.private_notes (participant_id, game_id, items) VALUES ($1, $2, '[]')", [
      p.rows[0]?.id,
      g,
    ]);
    await q('DELETE FROM bidrix.rooms WHERE id = $1', [r]);
    const left = await q('SELECT count(*)::int AS n FROM bidrix.private_notes WHERE game_id = $1', [g]);
    expect(left.rows[0]?.n).toBe(0);
  });

  test('instance settings is a single row', async () => {
    expect(await code(q("INSERT INTO bidrix.instance_settings (id, settings) VALUES (2, '{}')"))).toBe(
      '23514',
    );
  });
});
