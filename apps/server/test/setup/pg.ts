import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../../src/db/migrate.ts';

/**
 * Startet ein echtes PostgreSQL 19 für alle Server-Tests (kein SQLite, keine Mocks).
 * Eine migrierte Template-Datenbank wird pro Testdatei geklont.
 */
export const PG_IMAGE = 'postgres:19.0-alpine';
export const RUNTIME_ROLE = 'bidrix_app';
export const RUNTIME_PASSWORD = 'test-runtime-password';
export const TEMPLATE_DB = 'bidrix_template';

declare module 'vitest' {
  export interface ProvidedContext {
    pg: { host: string; port: number; ownerUser: string; ownerPassword: string };
  }
}

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  container = await new PostgreSqlContainer(PG_IMAGE)
    .withDatabase(TEMPLATE_DB)
    .withUsername('bidrix_owner')
    .withPassword('test-owner-password')
    // Unter Docker-Last (andere Container, parallele Builds) braucht der Start länger als der Standard.
    .withStartupTimeout(180_000)
    .start();
  const ownerUrl = container.getConnectionUri();
  const admin = new pg.Client({ connectionString: ownerUrl });
  await admin.connect();
  await admin.query(`CREATE ROLE ${RUNTIME_ROLE} LOGIN PASSWORD '${RUNTIME_PASSWORD}'`);
  await admin.end();
  await runMigrations(ownerUrl, RUNTIME_ROLE);
  project.provide('pg', {
    host: container.getHost(),
    port: container.getPort(),
    ownerUser: 'bidrix_owner',
    ownerPassword: 'test-owner-password',
  });
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
