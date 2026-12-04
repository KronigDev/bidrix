/**
 * Misst CPU und Arbeitsspeicher (RSS) eines fremden Prozesses sowie die DB-Verbindungen.
 *
 * Ohne zusätzliche Abhängigkeit: `process.cpuUsage()` gilt nur für den eigenen Prozess, und `pidusage`
 * fragt unter Windows `wmic` ab, das in aktuellen Windows-11-Versionen entfernt ist. Daher:
 * - Linux: `/proc/<pid>/stat` und `/proc/<pid>/status` direkt lesen (kein Kindprozess).
 * - Windows: genau eine dauerhaft laufende PowerShell, die alle 500 ms `TotalProcessorTime` und
 *   `WorkingSet64` ausgibt (kein Prozessstart pro Messpunkt).
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { cpuPercent } from './stats.ts';

export interface ProcSample {
  t: number;
  cpuPercent: number;
  rssMb: number;
}

export interface DbSample {
  t: number;
  total: number;
  active: number;
}

/** CPU (% eines Kerns) und Speicher des PostgreSQL-Containers laut `docker stats`. */
export interface ContainerSample {
  t: number;
  cpuPercent: number;
  memMb: number;
}

export interface Sampler {
  readonly proc: ProcSample[];
  readonly db: DbSample[];
  readonly container: ContainerSample[];
  stop: () => Promise<void>;
}

const INTERVAL_MS = 500;
const ROOT = resolve(import.meta.dirname, '../..');

interface PgClient {
  connect: () => Promise<void>;
  query: (sql: string) => Promise<{ rows: unknown[] }>;
  end: () => Promise<void>;
}
type PgModule = { Client: new (o: { connectionString: string }) => PgClient };

/** `pg` ist bereits Abhängigkeit des Servers; wir laden es von dort statt eine zweite Kopie einzutragen. */
export function loadPg(): PgModule {
  return createRequire(resolve(ROOT, 'apps/server/package.json'))('pg') as PgModule;
}

function clockTicks(): number {
  const r = spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8' });
  const n = Number(r.stdout.trim());
  return Number.isFinite(n) && n > 0 ? n : 100;
}

function startLinux(pid: number, out: ProcSample[]): () => void {
  const hz = clockTicks();
  let prev: { t: number; cpuMs: number } | null = null;
  const timer = setInterval(() => {
    void (async () => {
      try {
        const stat = await readFile(`/proc/${String(pid)}/stat`, 'utf8');
        // Feld 2 (comm) kann Leerzeichen enthalten; ab der schließenden Klammer zählen.
        const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
        const cpuMs = ((Number(fields[11]) + Number(fields[12])) / hz) * 1000;
        const status = await readFile(`/proc/${String(pid)}/status`, 'utf8');
        const rssKb = Number(/VmRSS:\s+(\d+)/u.exec(status)?.[1] ?? 0);
        const t = Date.now();
        if (prev) out.push({ t, cpuPercent: cpuPercent(prev.cpuMs, cpuMs, t - prev.t), rssMb: rssKb / 1024 });
        prev = { t, cpuMs };
      } catch {
        // Prozess beendet: nichts mehr messen.
      }
    })();
  }, INTERVAL_MS);
  return () => {
    clearInterval(timer);
  };
}

function startWindows(pid: number, out: ProcSample[]): () => void {
  const script = [
    `$p = Get-Process -Id ${String(pid)}`,
    'while ($true) {',
    '  $p.Refresh()',
    '  if ($p.HasExited) { break }',
    '  [Console]::Out.WriteLine(([int64]$p.TotalProcessorTime.TotalMilliseconds).ToString() + " " + $p.WorkingSet64.ToString())',
    '  [Console]::Out.Flush()',
    `  Start-Sleep -Milliseconds ${String(INTERVAL_MS)}`,
    '}',
  ].join('\n');
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  let prev: { t: number; cpuMs: number } | null = null;
  createInterface({ input: ps.stdout }).on('line', (line) => {
    const [cpu, ws] = line.trim().split(' ').map(Number);
    if (cpu === undefined || ws === undefined || Number.isNaN(cpu) || Number.isNaN(ws)) return;
    const t = Date.now();
    if (prev) out.push({ t, cpuPercent: cpuPercent(prev.cpuMs, cpu, t - prev.t), rssMb: ws / 1024 / 1024 });
    prev = { t, cpuMs: cpu };
  });
  return () => {
    ps.kill();
  };
}

/** Zählt Verbindungen zur Bidrix-Datenbank (ohne die eigene Messverbindung). */
async function startDb(ownerUrl: string, out: DbSample[]): Promise<() => Promise<void>> {
  const { Client } = loadPg();
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    client
      .query(
        `select count(*)::int as total, count(*) filter (where state <> 'idle')::int as active
           from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`,
      )
      .then(
        (r) => {
          const row = r.rows[0] as { total: number; active: number } | undefined;
          if (row) out.push({ t: Date.now(), total: row.total, active: row.active });
        },
        () => undefined,
      )
      .finally(() => {
        busy = false;
      });
  }, INTERVAL_MS);
  return async () => {
    clearInterval(timer);
    await client.end().catch(() => undefined);
  };
}

const UNIT_MB: Record<string, number> = { KiB: 1 / 1024, MiB: 1, GiB: 1024 };

/** Ein dauerhaft laufendes `docker stats` (aktualisiert etwa jede Sekunde). */
function startContainer(name: string, out: ContainerSample[]): () => void {
  const child = spawn('docker', ['stats', name, '--format', '{{.CPUPerc}} {{.MemUsage}}'], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    const m = /([\d.]+)%\s+([\d.]+)(KiB|MiB|GiB)/u.exec(line);
    if (!m) return;
    out.push({
      t: Date.now(),
      cpuPercent: Number(m[1]),
      memMb: Number(m[2]) * (UNIT_MB[m[3] ?? 'MiB'] ?? 1),
    });
  });
  return () => {
    child.kill();
  };
}

export async function startSampler(
  pid: number | null,
  ownerUrl: string | null,
  containerName: string | null = null,
): Promise<Sampler> {
  const proc: ProcSample[] = [];
  const db: DbSample[] = [];
  const container: ContainerSample[] = [];
  const stopContainer = containerName ? startContainer(containerName, container) : () => undefined;
  let stopProc: () => void = () => undefined;
  if (pid !== null) {
    if (process.platform === 'linux') stopProc = startLinux(pid, proc);
    else if (process.platform === 'win32') stopProc = startWindows(pid, proc);
    else process.stderr.write('CPU/RSS-Messung wird nur unter Linux und Windows unterstützt.\n');
  }
  const stopDb = ownerUrl ? await startDb(ownerUrl, db) : () => Promise.resolve();
  return {
    proc,
    db,
    container,
    stop: async () => {
      stopProc();
      stopContainer();
      await stopDb();
    },
  };
}
