import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, test } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';

const ORIGIN = 'http://localhost:8080';
const baseEnv = { PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: 'postgres://u:p@localhost:5432/bidrix' };

function config(over: Record<string, string> = {}): Config {
  return loadConfig({ ...baseEnv, ...over });
}

const okDb = { ping: () => Promise.resolve() };
const brokenDb = { ping: () => Promise.reject(new Error('down')) };

async function csrf(app: Awaited<ReturnType<typeof buildApp>>) {
  const r = await app.inject({ method: 'GET', url: '/api/session/csrf' });
  const cookie = r.cookies.find((c) => c.name === 'bx_csrf');
  if (!cookie) throw new Error('no csrf cookie');
  return { cookie: `bx_csrf=${cookie.value}`, token: cookie.value };
}

describe('config', () => {
  test('requires PUBLIC_ORIGIN and names the variable', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x' })).toThrow(/PUBLIC_ORIGIN/);
  });
  test('never prints secret values in errors', () => {
    try {
      loadConfig({ PUBLIC_ORIGIN: ORIGIN, DATABASE_URL: 'not a url with secret-pw' });
    } catch (e) {
      expect(String(e)).toContain('DATABASE_URL');
      expect(String(e)).not.toContain('secret-pw');
    }
  });
  test('defaults', () => {
    const c = config();
    expect(c).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      trustProxy: false,
      secureCookies: false,
      maxPlayersPerRoom: 12,
    });
    expect(config({ PUBLIC_ORIGIN: 'https://quiz.example.org' }).secureCookies).toBe(true);
  });
  test('database pool size defaults to 20 and is bounded', () => {
    expect(config().dbPoolMax).toBe(20);
    expect(config({ DB_POOL_MAX: '40' }).dbPoolMax).toBe(40);
    expect(() => config({ DB_POOL_MAX: '1' })).toThrow(/DB_POOL_MAX/);
    expect(() => config({ DB_POOL_MAX: '501' })).toThrow(/DB_POOL_MAX/);
  });
  test('rejects an origin with a path', () => {
    expect(() => config({ PUBLIC_ORIGIN: 'https://x.org/sub' })).toThrow(/PUBLIC_ORIGIN/);
  });
});

describe('http baseline', () => {
  test('health and readiness', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    expect((await app.inject('/api/health')).json()).toEqual({ status: 'ok' });
    expect((await app.inject('/api/ready')).statusCode).toBe(200);
    const broken = await buildApp({ config: config(), db: brokenDb });
    const r = await broken.inject('/api/ready');
    expect(r.statusCode).toBe(503);
    expect(r.body).not.toContain('down');
  });

  test('unknown api routes use the error format with a request id', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    const r = await app.inject('/api/nope');
    expect(r.statusCode).toBe(404);
    const body = r.json<{ error: { code: string; requestId: string } }>();
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(r.headers['x-request-id']);
  });

  test('sets security headers', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    const r = await app.inject('/api/health');
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });

  test('csrf: mutating requests need matching origin and token', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    app.post('/api/echo', () => ({ ok: true }));
    const { cookie, token } = await csrf(app);
    const send = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/api/echo', headers, payload: {} });
    expect((await send({ cookie, 'x-bidrix-csrf': token })).statusCode).toBe(403);
    expect((await send({ origin: 'https://evil.example', cookie, 'x-bidrix-csrf': token })).statusCode).toBe(
      403,
    );
    expect((await send({ origin: ORIGIN, cookie })).statusCode).toBe(403);
    expect((await send({ origin: ORIGIN, cookie, 'x-bidrix-csrf': 'wrong' })).statusCode).toBe(403);
    const ok = await send({ origin: ORIGIN, cookie, 'x-bidrix-csrf': token });
    expect(ok.statusCode).toBe(200);
    const denied = await send({ origin: 'https://evil.example', cookie, 'x-bidrix-csrf': token });
    expect(denied.json<{ error: { code: string } }>().error.code).toBe('CSRF');
  });

  test('csrf cookie is HttpOnly-free but SameSite=Strict', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    const r = await app.inject('/api/session/csrf');
    const c = r.cookies.find((x) => x.name === 'bx_csrf');
    expect(c?.sameSite).toBe('Strict');
    expect(r.json<{ token: string }>().token).toBe(c?.value);
  });

  test('rejects bodies over 1 MiB', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    app.post('/api/echo', () => ({ ok: true }));
    const { cookie, token } = await csrf(app);
    const r = await app.inject({
      method: 'POST',
      url: '/api/echo',
      headers: { origin: ORIGIN, cookie, 'x-bidrix-csrf': token, 'content-type': 'application/json' },
      payload: JSON.stringify({ x: 'a'.repeat(1_100_000) }),
    });
    expect(r.statusCode).toBe(413);
  });

  test('redacts cookies from logs', async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = pino({ level: 'info' }, sink);
    const app = await buildApp({ config: config(), db: okDb, logger });
    await app.inject({ url: '/api/session/csrf', headers: { cookie: 'bx_sid=supersecretvalue' } });
    expect(lines.join('')).not.toContain('supersecretvalue');
    expect(lines.length).toBeGreaterThan(0);
  });
});

test('health and readiness probes stay out of the info log, other requests do not', async () => {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const app = await buildApp({ config: config(), db: okDb, logger: pino({ level: 'info' }, sink) });
  await app.inject({ url: '/api/health' });
  await app.inject({ url: '/api/ready' });
  expect(lines.filter((l) => l.includes('/api/health') || l.includes('/api/ready'))).toEqual([]);
  await app.inject({ url: '/api/session/csrf' });
  expect(lines.some((l) => l.includes('/api/session/csrf'))).toBe(true);
});

describe('bearer requests', () => {
  test('are exempt from csrf when no cookies are sent', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    app.post('/api/v1/echo', () => ({ ok: true }));
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/echo',
      headers: { authorization: 'Bearer bxp_abc' },
      payload: {},
    });
    expect(r.statusCode).toBe(200);
  });
  test('still need csrf when cookies ride along', async () => {
    const app = await buildApp({ config: config(), db: okDb });
    app.post('/api/v1/echo', () => ({ ok: true }));
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/echo',
      headers: { authorization: 'Bearer bxp_abc', cookie: 'bx_sid=x' },
      payload: {},
    });
    expect(r.statusCode).toBe(403);
  });
});

describe('single page app', () => {
  test('defaults point at the web build and shipped content of this checkout', () => {
    const c = loadConfig({ PUBLIC_ORIGIN: 'http://localhost:8080', DATABASE_URL: 'postgres://x' });
    expect(c.webDistDir.replaceAll('\\', '/')).toMatch(/apps\/web\/dist$/u);
    expect(c.contentDir.replaceAll('\\', '/')).toMatch(/content\/question-sets$/u);
  });

  test('serves index.html for client routes and caches hashed assets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bidrix-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Bidrix</title>');
    writeFileSync(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
    const app = await buildApp({ config: config({ WEB_DIST_DIR: dir }), db: okDb });
    const page = await app.inject('/host/rooms/123');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>Bidrix</title>');
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    const asset = await app.inject('/assets/app-abc123.js');
    expect(asset.headers['cache-control']).toContain('immutable');
    expect((await app.inject('/api/missing')).statusCode).toBe(404);
  });
});

describe('csrf path variants', () => {
  test('encoded, doubled or dotted api paths cannot reach a route without csrf', async () => {
    const app = await buildApp({ config: config({ LOG_LEVEL: 'silent' }), db: okDb });
    app.post('/api/echo', () => ({ ok: true }));
    for (const url of ['/%61pi/echo', '/api/%65cho']) {
      const r = await app.inject({ method: 'POST', url, headers: { cookie: 'bx_sid=x' }, payload: {} });
      expect(r.statusCode, url).toBe(403);
    }
    for (const url of ['//api/echo', '/./api/echo', '/x/../api/echo', '/API/echo']) {
      const r = await app.inject({ method: 'POST', url, headers: { cookie: 'bx_sid=x' }, payload: {} });
      expect([403, 404], url).toContain(r.statusCode);
    }
  });
});
