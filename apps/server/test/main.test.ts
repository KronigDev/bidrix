import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const CONTENT = fileURLToPath(new URL('../../../content/question-sets', import.meta.url));
const BOOT_DEADLINE_MS = 90_000;

let t: TestDatabase;
let child: ChildProcess | undefined;
let base = '';
let output = '';

beforeAll(async () => {
  t = await createTestDatabase();
  const port = 41000 + Math.floor(Math.random() * 2000);
  base = `http://127.0.0.1:${String(port)}`;
  child = spawn(process.execPath, [MAIN], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_ORIGIN: 'http://localhost:8080',
      DATABASE_URL: t.url,
      DATA_DIR: mkdtempSync(join(tmpdir(), 'bidrix-main-')),
      CONTENT_DIR: CONTENT,
      LOG_LEVEL: 'info',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (d: Buffer) => (output += d.toString()));
  child.stderr?.on('data', (d: Buffer) => (output += d.toString()));
  const proc: { exited: number | null } = { exited: null };
  child.once('exit', (code) => (proc.exited = code ?? -1));
  // Start inkl. Modul-Laden, DB-Verbindung und Seed-Import dauert unter Docker-/CPU-Last deutlich länger als 15 s.
  const deadline = Date.now() + BOOT_DEADLINE_MS;
  while (Date.now() < deadline) {
    if (proc.exited !== null) throw new Error(`server exited with ${String(proc.exited)}:\n${output}`);
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* noch nicht bereit */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start within ${String(BOOT_DEADLINE_MS)} ms:\n${output}`);
}, BOOT_DEADLINE_MS + 30_000);

afterAll(async () => {
  child?.kill();
  await t.drop();
});

describe('production entry point', () => {
  test('boots with setup required, seeds content and is ready', async () => {
    expect((await fetch(`${base}/api/ready`)).status).toBe(200);
    const instance = (await (await fetch(`${base}/api/instance`)).json()) as { setupRequired: boolean };
    expect(instance.setupRequired).toBe(true);
    expect(output).toContain('Setup-Token:');
    const sets = await t.db.pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM bidrix.question_sets WHERE seed_key IS NOT NULL',
    );
    // Alle mitgelieferten Sets werden beim ersten Start importiert.
    expect(sets.rows[0]?.n).toBe(readdirSync(CONTENT).filter((f) => f.endsWith('.json')).length);
    expect(sets.rows[0]?.n).toBeGreaterThanOrEqual(15);
    const hb = await t.db.pool.query<{ at: Date | null }>(
      'SELECT last_heartbeat_at AS at FROM bidrix.instance_settings',
    );
    expect(hb.rows[0]?.at).not.toBeNull();
  });
});
