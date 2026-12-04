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

describe('ops backup and restore', { timeout: 120_000 }, () => {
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

/**
 * Statische Prüfungen des Compose-Stacks und der Betriebsskripte (ohne Docker): keine Standardpasswörter, Pflicht-
 * variablen mit `:?`, keine Host-Ports für Datenbanken, eindeutige Namen neben Listrix, strikte Shell-Skripte.
 */
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/gu, '\n');

/** Text eines Top-Level-Blocks (`services:`, `volumes:` …) bzw. eines Dienstes darin (zwei Leerzeichen Einzug). */
function block(yaml: string, key: string, indent = ''): string {
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => l === `${indent}${key}:`);
  if (start < 0) return '';
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && !line.startsWith(`${indent} `) && !line.trimStart().startsWith('#')) break;
    body.push(line);
  }
  return body.join('\n');
}

/** Namen der direkten Kinder eines Blocks mit gegebenem Einzug. */
const children = (text: string, indent: string) =>
  [...text.matchAll(new RegExp(`^${indent}([A-Za-z0-9_-]+):`, 'gmu'))].map((m) => m[1] ?? '');

const COMPOSE_FILES = ['compose.yaml', 'compose.dev.yaml'] as const;

describe('ops static checks', () => {
  test.each(COMPOSE_FILES)('%s has no literal or defaulted passwords', (file) => {
    const yaml = read(file);
    const secretLines = yaml.split('\n').filter((l) => /^\s+[A-Z0-9_]*PASSWORD:/u.test(l));
    expect(secretLines.length).toBeGreaterThanOrEqual(3);
    for (const line of secretLines) {
      // Wert muss vollständig eine Pflichtvariable sein: ${NAME:?Meldung}
      expect(line, line).toMatch(/PASSWORD:\s*\$\{[A-Z0-9_]+:\?[^}]+\}\s*$/u);
    }
    // Nirgends ein Standardwert für Passwörter, auch nicht in URLs.
    expect(yaml).not.toMatch(/\$\{[A-Z0-9_]*PASSWORD[A-Z0-9_]*:?-/u);
    for (const m of yaml.matchAll(/\$\{([A-Z0-9_]*PASSWORD[A-Z0-9_]*)([^}]*)\}/gu)) {
      expect(m[2], m[0]).toMatch(/^:\?/u);
    }
    expect(yaml).not.toMatch(/postgres:\/\/[^:\s]+:(?!\$\{)[^@\s]+@/u);
  });

  test('compose.yaml requires the public origin and all secrets with :?', () => {
    const yaml = read('compose.yaml');
    for (const name of [
      'BIDRIX_DB_SUPERUSER_PASSWORD',
      'BIDRIX_DB_OWNER_PASSWORD',
      'BIDRIX_DB_APP_PASSWORD',
      'BIDRIX_PUBLIC_ORIGIN',
    ]) {
      expect(yaml).toContain(`\${${name}:?`);
    }
  });

  test('database services publish no host port in production; dev binds to loopback only', () => {
    const prod = block(block(read('compose.yaml'), 'services'), 'bidrix-db', '  ');
    expect(prod).not.toBe('');
    expect(prod).not.toMatch(/^\s+ports:/mu);
    expect(prod).toMatch(/^\s+networks: \[backend\]/mu);
    expect(block(read('compose.yaml'), 'networks')).toMatch(/backend:\n\s+internal: true/u);

    const dev = block(block(read('compose.dev.yaml'), 'services'), 'bidrix-dev-db', '  ');
    const ports = [...dev.matchAll(/^\s+- '([^']+)'$/gmu)].map((m) => m[1] ?? '');
    expect(ports).toHaveLength(1);
    expect(ports[0]).toMatch(/^127\.0\.0\.1:/u);
    // Nicht 5432 als Standard: dort läuft typischerweise schon ein PostgreSQL (z. B. Listrix-Entwicklung).
    expect(ports[0]).not.toMatch(/:-5432\}/u);
  });

  test('all names are prefixed bidrix and differ from Listrix', () => {
    for (const file of COMPOSE_FILES) {
      const yaml = read(file);
      expect(yaml).toMatch(/^name: bidrix(-dev)?$/mu);
      const services = children(block(yaml, 'services'), '  ');
      expect(services.length).toBeGreaterThan(0);
      for (const s of services) expect(s).toMatch(/^bidrix-/u);
      for (const v of children(block(yaml, 'volumes'), '  ')) expect(v).toMatch(/^bidrix-/u);
      for (const m of yaml.matchAll(/^\s+(?:container_name|name): (\S+)$/gmu))
        expect(m[1]).toMatch(/^bidrix-/u);
      const code = yaml
        .split('\n')
        .filter((l) => !l.trimStart().startsWith('#'))
        .join('\n');
      expect(code.toLowerCase()).not.toContain('listrix');
    }
    // Host-Port der App: konfigurierbar, Standard 8090 (Listrix: 8080).
    expect(read('compose.yaml')).toContain("'${BIDRIX_BIND:-0.0.0.0}:${BIDRIX_PORT:-8090}:8080'");
  });

  test('both containers have healthchecks; the app runs as non-root with pinned pnpm', () => {
    const services = block(read('compose.yaml'), 'services');
    expect(block(services, 'bidrix-db', '  ')).toMatch(/healthcheck:\n\s+test: .*pg_isready/u);
    const dockerfile = read('docker/Dockerfile');
    expect(dockerfile).toMatch(/^HEALTHCHECK /mu);
    expect(dockerfile).toContain('/api/ready');
    expect(dockerfile).toMatch(/^ARG PNPM_VERSION=12\.26\.0$/mu);
    expect(dockerfile).toMatch(/pnpm install --prod --frozen-lockfile/u);
    const runtime = dockerfile.slice(dockerfile.lastIndexOf('AS runtime'));
    expect(runtime).toMatch(/^USER node$/mu);
    expect(runtime).not.toMatch(/^USER root$/mu);
  });

  test('.env.example has empty secrets and documents a generator', () => {
    const env = read('.env.example');
    for (const name of [
      'BIDRIX_DB_SUPERUSER_PASSWORD',
      'BIDRIX_DB_OWNER_PASSWORD',
      'BIDRIX_DB_APP_PASSWORD',
    ]) {
      expect(env).toMatch(new RegExp(`^${name}=$`, 'mu'));
    }
    expect(env).toMatch(/openssl rand/u);
    const gitignore = read('.gitignore');
    expect(gitignore).toMatch(/^\.env$/mu);
    expect(gitignore).toMatch(/^!\.env\.example$/mu);
  });

  test.each(['backup.sh', 'restore.sh', 'verify-backup.sh', 'lib.sh'])(
    '%s runs with set -euo pipefail',
    (name) => {
      expect(read(`scripts/ops/${name}`)).toMatch(/^set -euo pipefail$/mu);
    },
  );

  test('backup writes a timestamped pg_dump custom-format archive', () => {
    const backup = read('scripts/ops/backup.sh');
    expect(backup).toMatch(/pg_dump [^\n]*--format=custom/u);
    expect(backup).toContain('name="bidrix-$(date -u +%Y%m%dT%H%M%SZ).dump"');
  });

  test('restore refuses to run without an explicit confirmation', () => {
    const restore = read('scripts/ops/restore.sh');
    expect(restore).toContain('--confirm');
    expect(restore).toMatch(/\[ "\$confirm" = "\$target" \] \|\| die/u);
    expect(restore).toMatch(/Keine Bestätigung: ohne Terminal ist --confirm/u);
  });

  test('restore brings the app up even when its container does not exist (after compose down)', () => {
    // `start` scheitert ohne Container; `up` legt ihn an und lässt bidrix-migrate vorher laufen.
    for (const [file, call] of [
      ['scripts/ops/restore.sh', '$COMPOSE up -d --wait bidrix-app'],
      ['scripts/ops/restore.ps1', 'Invoke-Compose up -d --wait bidrix-app'],
    ] as const) {
      const text = read(file);
      expect(text).toContain(call);
      expect(text).not.toMatch(/\bstart bidrix-app\b/u);
    }
  });

  test('database names and passwords never reach a shell or process list unchecked', () => {
    const lib = read('scripts/ops/lib.sh');
    expect(lib).toMatch(/require_ident "\$database"/u);
    expect(lib).toMatch(/require_ident "\$APP_ROLE"/u);
    expect(lib).not.toMatch(/-v db='\$database'/u);
    expect(read('scripts/ops/restore.sh')).toMatch(/require_ident "\$target"/u);
    const roles = read('docker/postgres-init/10-roles.sh');
    expect(roles).toContain('\\getenv owner_pw BIDRIX_DB_OWNER_PASSWORD');
    expect(roles).toContain('\\getenv pw BIDRIX_DB_APP_PASSWORD');
    expect(roles).not.toMatch(/-v \w*pw=/u);
  });

  test('shell scripts are committed as executable', () => {
    const r = spawnSync('git', ['ls-files', '-s', 'scripts/ops', 'docker/postgres-init'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    if (r.status !== 0) return; // kein Git-Checkout (z. B. Tarball): nichts zu prüfen
    const modes = r.stdout
      .split('\n')
      .filter((l) => l.endsWith('.sh'))
      .map((l) => l.split(/\s+/u));
    expect(modes.length).toBeGreaterThanOrEqual(5);
    for (const [mode, , , path] of modes) expect(mode, path).toBe('100755');
  });
});
