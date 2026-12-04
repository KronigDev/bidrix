import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle', import.meta.url));
const ROLE = /^[a-z_][a-z0-9_]{0,62}$/u;

/**
 * Führt alle Migrationen mit dem Owner aus und vergibt danach ausschließlich DML-Rechte an die Runtime-Rolle.
 * Idempotent: ein zweiter Lauf ändert nichts.
 */
export async function runMigrations(ownerUrl: string, runtimeRole: string): Promise<void> {
  if (!ROLE.test(runtimeRole)) throw new Error('Ungültiger Name der Runtime-Rolle');
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_DIR });
    const role = `"${runtimeRole}"`;
    await client.query(`GRANT USAGE ON SCHEMA bidrix TO ${role}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA bidrix TO ${role}`);
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA bidrix TO ${role}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA bidrix GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role}`,
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA bidrix GRANT USAGE, SELECT ON SEQUENCES TO ${role}`,
    );
    await client.query(`REVOKE CREATE ON SCHEMA bidrix FROM ${role}`);
    await client.query(
      `INSERT INTO bidrix.instance_settings (id, settings) VALUES (1, '{}') ON CONFLICT (id) DO NOTHING`,
    );
  } finally {
    await client.end();
  }
}
