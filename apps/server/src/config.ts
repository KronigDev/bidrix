import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Pfade relativ zu diesem Checkout, unabhängig vom Arbeitsverzeichnis. */
const fromRepo = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const int = (def: number, min: number, max: number) => z.coerce.number().int().min(min).max(max).default(def);

const EnvSchema = z.object({
  PORT: int(8080, 1, 65535),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_ORIGIN: z.url().refine((u) => {
    const url = new URL(u);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.pathname === '/' || url.pathname === '') &&
      !url.search
    );
  }, 'muss eine Origin ohne Pfad sein, z. B. https://quiz.example.org'),
  DATABASE_URL: z.url(),
  MIGRATION_DATABASE_URL: z.url().optional(),
  DB_RUNTIME_ROLE: z
    .string()
    .regex(/^[a-z_][a-z0-9_]{0,62}$/u)
    .default('bidrix_app'),
  DB_POOL_MAX: int(20, 2, 500),
  TRUST_PROXY: z.string().default('false'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATA_DIR: z.string().default('./data'),
  WEB_DIST_DIR: z.string().default(fromRepo('apps/web/dist')),
  CONTENT_DIR: z.string().default(fromRepo('content/question-sets')),
  SESSION_IDLE_HOURS: int(12, 1, 24 * 30),
  SESSION_ABSOLUTE_DAYS: int(14, 1, 365),
  NOTES_RETENTION_HOURS: int(1, 0, 24 * 365),
  HISTORY_RETENTION_DAYS: int(365, 1, 3650),
  EVENTS_RETENTION_DAYS: int(30, 1, 3650),
  MAX_ROOMS: int(50, 1, 10_000),
  MAX_PLAYERS_PER_ROOM: int(12, 2, 64),
  AUTHOR_NAME: z.string().max(200).default(''),
  AUTHOR_URL: z.string().max(500).default(''),
  REPOSITORY_URL: z.string().max(500).default('https://github.com/KronigDev/bidrix'),
  SEED_CONTENT: bool.default(true),
});

export type TrustProxy = false | number | string[];

export interface Config {
  port: number;
  host: string;
  publicOrigin: string;
  secureCookies: boolean;
  databaseUrl: string;
  migrationDatabaseUrl: string | null;
  runtimeRole: string;
  /** Höchstzahl gleichzeitiger Datenbankverbindungen des App-Pools. */
  dbPoolMax: number;
  trustProxy: TrustProxy;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  dataDir: string;
  webDistDir: string;
  contentDir: string;
  sessionIdleHours: number;
  sessionAbsoluteDays: number;
  notesRetentionHours: number;
  historyRetentionDays: number;
  eventsRetentionDays: number;
  maxRooms: number;
  maxPlayersPerRoom: number;
  authorName: string;
  authorUrl: string;
  repositoryUrl: string;
  seedContent: boolean;
}

function parseTrustProxy(v: string): TrustProxy {
  if (v === 'false' || v === '') return false;
  if (/^\d+$/u.test(v)) return Number(v);
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Liest die Konfiguration. Fehlermeldungen nennen nur Variablennamen, nie Werte. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const r = EnvSchema.safeParse(env);
  if (!r.success) {
    const names = [...new Set(r.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`))];
    throw new Error(`Ungültige Konfiguration – ${names.join('; ')}`);
  }
  const e = r.data;
  const origin = new URL(e.PUBLIC_ORIGIN).origin;
  return {
    port: e.PORT,
    host: e.HOST,
    publicOrigin: origin,
    secureCookies: origin.startsWith('https://'),
    databaseUrl: e.DATABASE_URL,
    migrationDatabaseUrl: e.MIGRATION_DATABASE_URL ?? null,
    runtimeRole: e.DB_RUNTIME_ROLE,
    dbPoolMax: e.DB_POOL_MAX,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    logLevel: e.LOG_LEVEL,
    dataDir: e.DATA_DIR,
    webDistDir: e.WEB_DIST_DIR,
    contentDir: e.CONTENT_DIR,
    sessionIdleHours: e.SESSION_IDLE_HOURS,
    sessionAbsoluteDays: e.SESSION_ABSOLUTE_DAYS,
    notesRetentionHours: e.NOTES_RETENTION_HOURS,
    historyRetentionDays: e.HISTORY_RETENTION_DAYS,
    eventsRetentionDays: e.EVENTS_RETENTION_DAYS,
    maxRooms: e.MAX_ROOMS,
    maxPlayersPerRoom: e.MAX_PLAYERS_PER_ROOM,
    authorName: e.AUTHOR_NAME,
    authorUrl: e.AUTHOR_URL,
    repositoryUrl: e.REPOSITORY_URL,
    seedContent: e.SEED_CONTENT,
  };
}
