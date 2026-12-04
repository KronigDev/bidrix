import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

/**
 * Backup und Restore gegen ein echtes PostgreSQL (dasselbe offizielle Image wie in compose.yaml).
 * Die Skripte sprechen die Datenbank über BIDRIX_DB_EXEC an; im Betrieb ist das `docker compose exec -T bidrix-db`,
 * hier `docker exec -i <container>`. BIDRIX_COMPOSE=":" macht das Stoppen/Starten der App zum No-op.
 */
const PG_IMAGE = 'postgres:19.0-alpine3.24';
const OPS = fileURLToPath(new URL('.', import.meta.url)).replace(/\\/gu, '/');
/** Dasselbe Init-Skript wie im Compose-Stack: Owner ohne Superuser-Rechte, Runtime-Rolle. */
const INIT = fileURLToPath(new URL('../../docker/postgres-init/', import.meta.url)).replace(/\\/gu, '/');
const BASH =
  process.platform === 'win32' && existsSync('C:/Program Files/Git/bin/bash.exe')
    ? 'C:/Program Files/Git/bin/bash.exe'
    : 'bash';

let container = '';
let dir = '';

function run(cmd: string, args: string[], input = '', env: NodeJS.ProcessEnv = {}): SpawnSyncReturns<string> {
  return spawnSync(cmd, args, {
    input,
    encoding: 'utf8',
    env: { ...process.env, MSYS_NO_PATHCONV: '1', ...env },
    timeout: 120_000,
  });
}

function sql(query: string): string {
  const r = run(
    'docker',
    ['exec', '-i', container, 'psql', '-U', 'bidrix_owner', '-d', 'bidrix', '-Atq', '-v', 'ON_ERROR_STOP=1'],
    query,
  );
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout.trim();
}

function script(
  name: string,
  args: string[],
  input = '',
  extra: NodeJS.ProcessEnv = {},
): SpawnSyncReturns<string> {
  return run(BASH, [`${OPS}${name}`, ...args], input, {
    BIDRIX_DB_EXEC: `docker exec -i ${container}`,
    BIDRIX_COMPOSE: ':',
    BACKUP_DIR: dir,
    ...extra,
  });
}

const dumps = (d = dir) =>
  readdirSync(d)
    .filter((f) => f.endsWith('.dump'))
    .sort();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bidrix-backup-')).replace(/\\/gu, '/');
  // Wie compose.yaml: Bootstrap-Superuser `postgres`, Owner und Runtime-Rolle aus dem Init-Skript.
  const created = run('docker', [
    'create',
    '-e',
    'POSTGRES_USER=postgres',
    '-e',
    `POSTGRES_PASSWORD=${randomBytes(16).toString('hex')}`,
    '-e',
    'POSTGRES_DB=bidrix',
    '-e',
    'BIDRIX_DB_OWNER_USER=bidrix_owner',
    '-e',
    `BIDRIX_DB_OWNER_PASSWORD=${randomBytes(16).toString('hex')}`,
    '-e',
    `BIDRIX_DB_APP_PASSWORD=${randomBytes(16).toString('hex')}`,
    PG_IMAGE,
  ]);
  if (created.status !== 0) throw new Error(`docker create failed: ${created.stderr}`);
  container = created.stdout.trim();
  const copied = run('docker', ['cp', `${INIT}.`, `${container}:/docker-entrypoint-initdb.d/`]);
  if (copied.status !== 0) throw new Error(`docker cp failed: ${copied.stderr}`);
  const started = run('docker', ['start', container]);
  if (started.status !== 0) throw new Error(`docker start failed: ${started.stderr}`);
  // Erst bereit, wenn der endgültige Server über TCP lauscht (der Init-Server lauscht nur auf dem Socket).
  for (let i = 0; i < 120; i++) {
    if (
      run('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'bidrix'])
        .status === 0
    )
      break;
    await new Promise((r) => setTimeout(r, 500));
  }
  // Wie die Migration: Schema und Tabellen legt der Owner an (lokaler Socket, kein Superuser).
  sql(`CREATE SCHEMA bidrix;
       CREATE TABLE bidrix.probe (id int PRIMARY KEY, label text NOT NULL);
       GRANT USAGE ON SCHEMA bidrix TO bidrix_app;
       GRANT SELECT, INSERT, UPDATE, DELETE ON bidrix.probe TO bidrix_app;
       INSERT INTO bidrix.probe VALUES (1, 'original');`);
}, 120_000);

afterAll(() => {
  if (container) run('docker', ['rm', '-f', container]);
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('ops backup and restore', { timeout: 120_000 }, () => {
  let backup = '';

  test('backup writes a verified dump with checksum and rotates old ones', () => {
    for (const day of ['20200101', '20200102']) {
      writeFileSync(join(dir, `bidrix-${day}T000000Z.dump`), 'old');
      writeFileSync(join(dir, `bidrix-${day}T000000Z.dump.sha256`), 'old');
    }
    const r = script('backup.sh', [], '', { BACKUP_KEEP: '2' });
    expect(r.status, r.stderr).toBe(0);
    const files = dumps();
    expect(files).toHaveLength(2);
    expect(files[0]).toBe('bidrix-20200102T000000Z.dump');
    const newest = files[1] ?? '';
    expect(newest).toMatch(/^bidrix-\d{8}T\d{6}Z\.dump$/u);
    expect(existsSync(join(dir, 'bidrix-20200101T000000Z.dump.sha256'))).toBe(false);
    backup = `${dir}/${newest}`;
    const hash = createHash('sha256').update(readFileSync(backup)).digest('hex');
    expect(readFileSync(`${backup}.sha256`, 'utf8')).toBe(`${hash}  ${newest}\n`);
    expect(r.stdout).toContain(newest);
  });

  test('restore refuses without explicit confirmation and leaves data untouched', () => {
    sql(
      `UPDATE bidrix.probe SET label = 'changed' WHERE id = 1; INSERT INTO bidrix.probe VALUES (2, 'new');`,
    );
    const none = script('restore.sh', [backup]);
    expect(none.status).not.toBe(0);
    expect(none.stderr).toMatch(/Bestätigung/u);
    const wrong = script('restore.sh', [backup, '--confirm', 'production']);
    expect(wrong.status).not.toBe(0);
    expect(sql('SELECT label FROM bidrix.probe WHERE id = 1')).toBe('changed');
  });

  test('restore refuses a corrupt archive before touching the database', () => {
    const bad = `${dir}/corrupt.dump`;
    writeFileSync(bad, randomBytes(4096));
    const r = script('restore.sh', [bad, '--confirm', 'bidrix']);
    expect(r.status).not.toBe(0);
    expect(sql('SELECT count(*) FROM bidrix.probe')).toBe('2');
  });

  test('restore refuses an archive whose checksum does not match', () => {
    const copy = `${dir}/tampered.dump`;
    writeFileSync(copy, readFileSync(backup));
    writeFileSync(`${copy}.sha256`, `${'0'.repeat(64)}  tampered.dump\n`);
    const r = script('restore.sh', [copy, '--confirm', 'bidrix']);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/Prüfsumme/u);
    expect(sql('SELECT count(*) FROM bidrix.probe')).toBe('2');
  });

  test('confirmed restore brings back the backed-up state and keeps grants', () => {
    const r = script('restore.sh', [backup, '--confirm', 'bidrix']);
    expect(r.status, r.stderr).toBe(0);
    expect(sql('SELECT label FROM bidrix.probe ORDER BY id')).toBe('original');
    expect(sql(`SELECT has_table_privilege('bidrix_app', 'bidrix.probe', 'UPDATE')`)).toBe('t');
    expect(sql(`SELECT has_database_privilege('bidrix_app', 'bidrix', 'CONNECT')`)).toBe('t');
    // Wiederhergestellte Objekte und die Datenbank gehören dem Owner, der kein Superuser ist.
    expect(sql(`SELECT tableowner FROM pg_tables WHERE schemaname = 'bidrix' AND tablename = 'probe'`)).toBe(
      'bidrix_owner',
    );
    expect(sql(`SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'bidrix'`)).toBe(
      'bidrix_owner',
    );
    expect(sql(`SELECT rolsuper FROM pg_roles WHERE rolname = 'bidrix_owner'`)).toBe('f');
    expect(sql(`SELECT has_database_privilege('bidrix_app', 'postgres', 'CONNECT')`)).toBe('f');
    // Vor dem Überschreiben wurde automatisch ein Sicherheitsbackup des alten Zustands angelegt.
    expect(dumps(`${dir}/pre-restore`)).toHaveLength(1);
  });

  test('verify-backup restores into a throwaway database and reports row counts', () => {
    const r = script('verify-backup.sh', [backup]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/bidrix\.probe\s*\|?\s*1/u);
    expect(r.stdout).toContain('Backup OK');
    expect(sql(`SELECT count(*) FROM pg_database WHERE datname LIKE 'bidrix_verify%'`)).toBe('0');
  });
});
