import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../../src/app.ts';
import { loadConfig, type Config } from '../../src/config.ts';
import type { TestDatabase } from './db.ts';

export const ORIGIN = 'http://localhost:8080';

export function testConfig(over: Record<string, string> = {}): Config {
  return loadConfig({
    PUBLIC_ORIGIN: ORIGIN,
    DATABASE_URL: 'postgres://u:p@localhost/x',
    LOG_LEVEL: 'silent',
    ...over,
  });
}

export interface Clock {
  now: number;
  fn: () => number;
  advance(ms: number): void;
}

export function fakeClock(start = Date.parse('2026-12-03T12:00:00Z')): Clock {
  const c: Clock = {
    now: start,
    fn: () => c.now,
    advance(ms) {
      c.now += ms;
    },
  };
  return c;
}

export async function testApp(
  t: TestDatabase,
  opts: { clock?: Clock; config?: Record<string, string>; realtime?: { disconnectGraceMs?: number } } = {},
): Promise<FastifyInstance> {
  return buildApp({
    config: testConfig(opts.config),
    db: t.db,
    database: t.db,
    ...(opts.clock ? { clock: opts.clock.fn } : {}),
    ...(opts.realtime ? { realtime: opts.realtime } : {}),
  });
}

/** Browser-ähnlicher Client: Cookie-Jar, Origin und CSRF-Header automatisch. */
export class Browser {
  readonly app: FastifyInstance;
  readonly cookies = new Map<string, string>();
  readonly ip: string;
  constructor(app: FastifyInstance, ip = '10.0.0.1') {
    this.app = app;
    this.ip = ip;
  }
  cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async request(
    method: InjectOptions['method'],
    url: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    if (method !== 'GET' && !this.cookies.has('bx_csrf')) await this.request('GET', '/api/session/csrf');
    const headers: Record<string, string> = { origin: ORIGIN };
    if (this.cookies.size > 0) headers.cookie = this.cookieHeader();
    const csrf = this.cookies.get('bx_csrf');
    if (csrf) headers['x-bidrix-csrf'] = csrf;
    const r = await this.app.inject({
      method,
      url,
      headers,
      remoteAddress: this.ip,
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
    for (const c of r.cookies) {
      if (c.maxAge === 0 || (c.expires && c.expires.getTime() < Date.now())) this.cookies.delete(c.name);
      else this.cookies.set(c.name, c.value);
    }
    return r;
  }
  get(url: string) {
    return this.request('GET', url);
  }
  post(url: string, payload: unknown = {}) {
    return this.request('POST', url, payload);
  }
  put(url: string, payload: unknown = {}) {
    return this.request('PUT', url, payload);
  }
  patch(url: string, payload: unknown = {}) {
    return this.request('PATCH', url, payload);
  }
  delete(url: string) {
    return this.request('DELETE', url);
  }
}

export function errorCode(r: LightMyRequestResponse): string | undefined {
  return r.json<{ error?: { code: string } }>().error?.code;
}

export async function createUser(
  t: TestDatabase,
  username: string,
  role: 'admin' | 'moderator',
  password = 'test-password-123',
): Promise<string> {
  const { hashPassword } = await import('../../src/auth/password.ts');
  const r = await t.db.pool.query<{ id: string }>(
    'INSERT INTO bidrix.users (username, username_lower, password_hash, role) VALUES ($1::varchar, lower($1::varchar), $2, $3) RETURNING id',
    [username, await hashPassword(password), role],
  );
  return r.rows[0]?.id ?? '';
}

let ipCounter = 0;
export async function loggedIn(
  app: FastifyInstance,
  username: string,
  password = 'test-password-123',
): Promise<Browser> {
  ipCounter++;
  const br = new Browser(app, `10.200.${String(Math.floor(ipCounter / 250))}.${String(ipCounter % 250)}`);
  const r = await br.post('/api/auth/login', { username, password });
  if (r.statusCode !== 200) throw new Error(`login failed for ${username}: ${r.body}`);
  return br;
}
