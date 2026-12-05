/** Reine Hilfsfunktionen des Lasttests: Perzentile, Zusammenfassungen, CPU-Anteil, Argumente. */

export interface Summary {
  count: number;
  min: number | null;
  mean: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  max: number | null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Perzentil nach der Nearest-Rank-Methode auf (unsortierten) Werten; `null` bei leerer Eingabe. */
export function percentile(values: readonly number[], p: number): number | null {
  if (!(p > 0 && p <= 100)) throw new RangeError(`Perzentil außerhalb von (0, 100]: ${String(p)}`);
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)] ?? null;
}

export function summarize(values: readonly number[]): Summary {
  if (values.length === 0) {
    return { count: 0, min: null, mean: null, p50: null, p95: null, p99: null, max: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (p: number) => {
    const v = percentile(sorted, p);
    return v === null ? null : round2(v);
  };
  return {
    count: sorted.length,
    min: round2(sorted[0] ?? 0),
    mean: round2(sorted.reduce((s, v) => s + v, 0) / sorted.length),
    p50: pick(50),
    p95: pick(95),
    p99: pick(99),
    max: round2(sorted.at(-1) ?? 0),
  };
}

/** CPU-Zeit (ms) pro Wandzeit (ms) in Prozent eines Kerns; kann über 100 liegen. */
export function cpuPercent(prevCpuMs: number, curCpuMs: number, wallMs: number): number {
  if (wallMs <= 0 || curCpuMs < prevCpuMs) return 0;
  return round2(((curCpuMs - prevCpuMs) / wallMs) * 100);
}

export interface LoadArgs {
  rooms: number;
  players: number;
  rounds: number;
  /** Bestehende Instanz statt eigenem Stack. */
  origin: string | null;
  /** Port des eigenen Stacks. */
  port: number;
  /** Bedenkzeit des Moderators zwischen zwei Kommandos (ms). */
  thinkMs: number;
  /** Zielgebot je Runde: so weit wird geboten, so viele richtige Begriffe braucht der Beweis (Standard: 3). */
  attempts: number | null;
  user: string;
  /** Prozess-ID des Servers bei `--origin` (optional, für CPU/RSS). */
  pid: number | null;
}

const NUMERIC = {
  rooms: 1,
  players: 1,
  rounds: 1,
  port: 1,
  thinkMs: 0,
  attempts: 1,
  pid: 1,
} as const;
type NumericKey = keyof typeof NUMERIC;

const FLAGS: Record<string, keyof LoadArgs> = {
  '--rooms': 'rooms',
  '--players': 'players',
  '--rounds': 'rounds',
  '--origin': 'origin',
  '--port': 'port',
  '--think-ms': 'thinkMs',
  '--attempts': 'attempts',
  '--user': 'user',
  '--pid': 'pid',
};

export function parseArgs(argv: readonly string[]): LoadArgs {
  const args: LoadArgs = {
    rooms: 1,
    players: 4,
    rounds: 1,
    origin: null,
    port: 8095,
    thinkMs: 300,
    attempts: null,
    user: 'lasttest',
    pid: null,
  };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i] ?? '';
    const key = FLAGS[flag];
    const raw = argv[i + 1];
    if (!key) throw new Error(`Unbekannte Option: ${flag}`);
    if (raw === undefined) throw new Error(`Wert fehlt für ${flag}`);
    if (key in NUMERIC) {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < NUMERIC[key as NumericKey]) {
        throw new Error(`Ungültiger Wert für ${key}: ${raw}`);
      }
      (args as unknown as Record<string, number>)[key] = n;
    } else {
      (args as unknown as Record<string, string>)[key] = raw;
    }
  }
  return args;
}
