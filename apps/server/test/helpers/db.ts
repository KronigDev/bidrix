import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { createDb, type Database } from '../../src/db/pool.ts';

const RUNTIME_ROLE = 'bidrix_app';
const RUNTIME_PASSWORD = 'test-runtime-password';
const TEMPLATE_DB = 'bidrix_template';
/** Verbindungsaufbau unter Docker-/CPU-Last: 5 s (Produktionswert) reichten in Lasttests der Suite nicht. */
const CONNECT_TIMEOUT_MS = 30_000;
/** Höchstens so lange auf eine belegte Template-DB warten (SQLSTATE 55006, z. B. Autovacuum). */
const CLONE_DEADLINE_MS = 60_000;

export interface TestDatabase {
  url: string;
  ownerUrl: string;
  name: string;
  db: Database;
  drop(): Promise<void>;
}

function url(user: string, password: string, database: string): string {
  const { host, port } = inject('pg');
  return `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

/** Eigene, frisch migrierte Datenbank (Klon der Template-DB) mit Runtime-Benutzer. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const { ownerUser, ownerPassword } = inject('pg');
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({
    connectionString: url(ownerUser, ownerPassword, 'postgres'),
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  await admin.connect();
  // CREATE DATABASE … TEMPLATE braucht eine Template-DB ohne offene Verbindungen; nur diesen Fall wiederholen.
  const deadline = Date.now() + CLONE_DEADLINE_MS;
  for (;;) {
    try {
      await admin.query(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB}`);
      break;
    } catch (e) {
      if ((e as { code?: string }).code !== '55006' || Date.now() > deadline) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  await admin.end();
  const runtimeUrl = url(RUNTIME_ROLE, RUNTIME_PASSWORD, name);
  const db = createDb(runtimeUrl, { connectionTimeoutMs: CONNECT_TIMEOUT_MS });
  return {
    url: runtimeUrl,
    ownerUrl: url(ownerUser, ownerPassword, name),
    name,
    db,
    async drop() {
      await db.close();
      const c = new pg.Client({
        connectionString: url(ownerUser, ownerPassword, 'postgres'),
        connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}
