/**
 * Startet einen vollständigen lokalen Bidrix-Stack für Screenshots und E2E-Tests:
 * PostgreSQL im Container, Migration, echter Server mit gebautem Frontend. Nichts verlässt den Rechner.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const PG_IMAGE = 'postgres:19.0-alpine3.24';
const OWNER_PW = 'screens_owner_pw';
const APP_PW = 'screens_app_pw';

export interface Stack {
  origin: string;
  setupToken: string;
  /** Server-Prozess neu starten (gleiche Datenbank), z. B. für Wiederherstellungstests. */
  restartServer: () => Promise<void>;
  /** Prozess-ID des Servers (für CPU-/Speichermessung im Lasttest). */
  serverPid: number;
  /** Owner-Verbindung zur Test-Datenbank (z. B. für pg_stat_activity). */
  ownerUrl: string;
  stop: () => Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function docker(args: string[], allowFail = false): string {
  const r = spawnSync('docker', args, { encoding: 'utf8' });
  if (r.status !== 0 && !allowFail) throw new Error(`docker ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

async function until<T>(
  what: string,
  fn: () => Promise<T | null> | T | null,
  timeoutMs = 60_000,
): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v !== null) return v;
    if (Date.now() > end) throw new Error(`Zeitüberschreitung: ${what}`);
    await sleep(300);
  }
}

export async function startStack({
  port = 8091,
  log = false,
  env = {},
}: { port?: number; log?: boolean; env?: Record<string, string> } = {}): Promise<Stack> {
  const name = `bidrix-stack-${String(port)}`;
  docker(['rm', '-f', name], true);
  docker([
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    '-e',
    'POSTGRES_USER=bidrix_owner',
    '-e',
    `POSTGRES_PASSWORD=${OWNER_PW}`,
    '-e',
    'POSTGRES_DB=bidrix',
    '-p',
    '127.0.0.1::5432',
    PG_IMAGE,
  ]);
  // TCP statt Socket: der Init-Server des Images lauscht nur lokal, erst der endgültige Server per TCP.
  await until('PostgreSQL', () =>
    spawnSync('docker', [
      'exec',
      name,
      'psql',
      '-h',
      '127.0.0.1',
      '-U',
      'bidrix_owner',
      '-d',
      'bidrix',
      '-c',
      'select 1',
    ]).status === 0
      ? true
      : null,
  );
  docker([
    'exec',
    name,
    'psql',
    '-h',
    '127.0.0.1',
    '-U',
    'bidrix_owner',
    '-d',
    'bidrix',
    '-c',
    `CREATE ROLE bidrix_app LOGIN PASSWORD '${APP_PW}'`,
  ]);
  const pgPort = docker(['port', name, '5432']).split(':').at(-1) ?? '';
  const ownerUrl = `postgres://bidrix_owner:${OWNER_PW}@127.0.0.1:${pgPort}/bidrix`;
  const appUrl = `postgres://bidrix_app:${APP_PW}@127.0.0.1:${pgPort}/bidrix`;

  const mig = spawnSync(process.execPath, ['apps/server/src/migrate-cli.ts'], {
    cwd: ROOT,
    env: { ...process.env, MIGRATION_DATABASE_URL: ownerUrl },
    encoding: 'utf8',
  });
  if (mig.status !== 0) throw new Error(`Migration fehlgeschlagen: ${mig.stderr}`);

  const dataDir = await mkdtemp(join(tmpdir(), 'bidrix-stack-'));
  const origin = `http://localhost:${String(port)}`;
  const spawnServer = (): ChildProcess =>
    spawn(process.execPath, ['apps/server/src/main.ts'], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        PUBLIC_ORIGIN: origin,
        DATABASE_URL: appUrl,
        DATA_DIR: dataDir,
        LOG_LEVEL: log ? 'info' : 'warn',
        AUTHOR_NAME: 'Bidrix',
        REPOSITORY_URL: '',
        ...env,
      },
      stdio: log ? 'inherit' : 'ignore',
    });
  const ready = () =>
    until('Server bereit', async () => {
      try {
        return (await fetch(`${origin}/api/ready`)).ok ? true : null;
      } catch {
        return null;
      }
    });
  let server = spawnServer();
  await ready();
  const setupToken = await until('Setup-Token', async () => {
    try {
      return (await readFile(join(dataDir, 'setup-token.txt'), 'utf8')).trim() || null;
    } catch {
      return null;
    }
  });
  return {
    origin,
    setupToken,
    restartServer: async () => {
      const old = server;
      await new Promise<void>((done) => {
        old.once('exit', () => {
          done();
        });
        old.kill();
      });
      server = spawnServer();
      await ready();
    },
    get serverPid() {
      return server.pid ?? 0;
    },
    ownerUrl,
    stop: async () => {
      server.kill();
      docker(['rm', '-f', name], true);
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}
