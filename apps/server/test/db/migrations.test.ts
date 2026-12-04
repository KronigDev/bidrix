import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { runMigrations } from '../../src/db/migrate.ts';
import { createTestDatabase, type TestDatabase } from '../helpers/db.ts';

let t: TestDatabase;
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.drop();
});

async function pgError(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

describe('migrations', () => {
  test('re-running migrations is a no-op', async () => {
    await runMigrations(t.ownerUrl, 'bidrix_app');
    const r = await t.db.pool.query<{ n: string }>(
      "SELECT count(*)::text AS n FROM information_schema.tables WHERE table_schema = 'bidrix'",
    );
    expect(Number(r.rows[0]?.n)).toBeGreaterThanOrEqual(19);
  });

  test('the runtime role can write data but cannot change the schema', async () => {
    await t.db.pool.query(
      "INSERT INTO bidrix.users (username, username_lower, password_hash, role) VALUES ('a','a','x','admin')",
    );
    expect(await pgError(t.db.pool.query('CREATE TABLE bidrix.evil (id int)'))).toBe('42501');
    expect(await pgError(t.db.pool.query('DROP TABLE bidrix.users'))).toBe('42501');
    expect(await pgError(t.db.pool.query('CREATE TABLE public.evil (id int)'))).toBe('42501');
  });

  test('rejects an unsafe runtime role name', async () => {
    await expect(runMigrations(t.ownerUrl, 'x; DROP TABLE y')).rejects.toThrow(/Runtime-Rolle/);
  });

  test('ping works and the pool enforces a statement timeout', async () => {
    await expect(t.db.ping()).resolves.toBeUndefined();
    const r = await t.db.pool.query<{ statement_timeout: string }>('SHOW statement_timeout');
    expect(r.rows[0]?.statement_timeout).toBe('5s');
  });
});
