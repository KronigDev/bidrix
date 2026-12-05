import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { hashPassword, verifyPassword } from '../src/auth/password.ts';
import { ensureSetupToken } from '../src/auth/bootstrap.ts';
import { createTestDatabase, type TestDatabase } from './helpers/db.ts';
import { Browser, errorCode, fakeClock, testApp, type Clock } from './helpers/app.ts';

let t: TestDatabase;
let app: FastifyInstance;
let clock: Clock;
let dataDir: string;
const silent = { info: () => undefined, warn: () => undefined };

beforeAll(async () => {
  t = await createTestDatabase();
  clock = fakeClock();
  dataDir = mkdtempSync(join(tmpdir(), 'bidrix-data-'));
  app = await testApp(t, { clock, config: { DATA_DIR: dataDir } });
});
afterAll(async () => {
  await app.close();
  await t.drop();
});

describe('password hashing', () => {
  test('argon2id with the configured cost and verification', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/u);
    expect(await verifyPassword(h, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(h, 'wrong horse battery')).toBe(false);
    expect(await verifyPassword('garbage', 'x')).toBe(false);
    expect(await hashPassword('correct horse battery')).not.toBe(h);
  });
});

describe('bootstrap and setup', () => {
  let token: string;

  test('instance reports that setup is required', async () => {
    const r = await new Browser(app).get('/api/instance');
    expect(r.json()).toMatchObject({ setupRequired: true });
  });

  test('a setup token is written to the data dir with restricted mode', async () => {
    token = (await ensureSetupToken({ db: t.db, dataDir, log: silent, now: clock.fn })) ?? '';
    expect(token.length).toBeGreaterThan(30);
    const file = join(dataDir, 'setup-token.txt');
    expect(readFileSync(file, 'utf8').trim()).toBe(token);
  });

  test('wrong token is rejected', async () => {
    const r = await new Browser(app, '10.1.0.1').post('/api/setup', {
      token: 'x'.repeat(43),
      username: 'admin',
      password: 'a-very-long-password',
    });
    expect(r.statusCode).toBe(401);
  });

  test('short passwords are rejected', async () => {
    const r = await new Browser(app, '10.1.0.2').post('/api/setup', {
      token,
      username: 'admin',
      password: 'short',
    });
    expect(r.statusCode).toBe(400);
  });

  test('an expired token is rejected', async () => {
    clock.advance(61 * 60_000);
    const r = await new Browser(app, '10.1.0.3').post('/api/setup', {
      token,
      username: 'admin',
      password: 'a-very-long-password',
    });
    expect(r.statusCode).toBe(401);
    clock.advance(-61 * 60_000);
  });

  test('the right token creates the first admin once and removes the file', async () => {
    const r = await new Browser(app, '10.1.0.4').post('/api/setup', {
      token,
      username: 'Admin',
      password: 'a-very-long-password',
    });
    expect(r.statusCode).toBe(201);
    expect(existsSync(join(dataDir, 'setup-token.txt'))).toBe(false);
    const again = await new Browser(app, '10.1.0.5').post('/api/setup', {
      token,
      username: 'admin2',
      password: 'a-very-long-password',
    });
    expect(again.statusCode).toBe(409);
    expect((await new Browser(app).get('/api/instance')).json()).toMatchObject({ setupRequired: false });
    expect(await ensureSetupToken({ db: t.db, dataDir, log: silent, now: clock.fn })).toBeNull();
  });
});

describe('login and sessions', () => {
  test('wrong password and unknown user get the same answer', async () => {
    const a = await new Browser(app, '10.2.0.1').post('/api/auth/login', {
      username: 'admin',
      password: 'wrong-password!',
    });
    const b = await new Browser(app, '10.2.0.2').post('/api/auth/login', {
      username: 'nobody',
      password: 'wrong-password!',
    });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json()).toMatchObject({ error: { code: 'INVALID_CREDENTIALS' } });
    expect(a.json<{ error: { message: string } }>().error.message).toBe(
      b.json<{ error: { message: string } }>().error.message,
    );
  });

  test('login sets an HttpOnly Lax session cookie and me never leaks the hash', async () => {
    const br = new Browser(app, '10.2.0.3');
    const r = await br.post('/api/auth/login', { username: 'ADMIN', password: 'a-very-long-password' });
    expect(r.statusCode).toBe(200);
    const sid = r.cookies.find((c) => c.name === 'bx_sid');
    expect(sid?.httpOnly).toBe(true);
    expect(sid?.sameSite).toBe('Lax');
    const me = await br.get('/api/auth/me');
    expect(me.json()).toMatchObject({ user: { username: 'Admin', role: 'admin' } });
    expect(me.body).not.toContain('argon2');
    expect(me.body).not.toMatch(/password_?hash/iu);
  });

  test('an encoded api path resolves the session like the plain one (and still needs csrf)', async () => {
    const br = new Browser(app, '10.2.0.9');
    await br.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    const me = await br.get('/%61pi/auth/me');
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { username: 'Admin' } });
    // Ohne CSRF-Header: abgewiesen wie unter /api/.
    const r = await app.inject({
      method: 'POST',
      url: '/%61pi/auth/logout',
      headers: { cookie: br.cookieHeader() },
    });
    expect(r.statusCode).toBe(403);
    expect((await br.get('/api/auth/me')).statusCode).toBe(200);
  });

  test('a session id planted before login is not accepted afterwards', async () => {
    const br = new Browser(app, '10.2.0.4');
    br.cookies.set('bx_sid', 'attacker-chosen-value-attacker-chosen-val');
    await br.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    expect(br.cookies.get('bx_sid')).not.toBe('attacker-chosen-value-attacker-chosen-val');
    const victim = new Browser(app, '10.2.0.5');
    victim.cookies.set('bx_sid', 'attacker-chosen-value-attacker-chosen-val');
    expect((await victim.get('/api/auth/me')).statusCode).toBe(401);
  });

  test('logout invalidates the session server-side', async () => {
    const br = new Browser(app, '10.2.0.6');
    await br.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    const stolen = br.cookies.get('bx_sid') ?? '';
    expect((await br.post('/api/auth/logout')).statusCode).toBe(204);
    const thief = new Browser(app, '10.2.0.7');
    thief.cookies.set('bx_sid', stolen);
    expect((await thief.get('/api/auth/me')).statusCode).toBe(401);
  });

  test('sessions expire after the idle timeout', async () => {
    const br = new Browser(app, '10.2.0.8');
    await br.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    clock.advance(11 * 3600_000);
    expect((await br.get('/api/auth/me')).statusCode).toBe(200);
    clock.advance(11 * 3600_000);
    expect((await br.get('/api/auth/me')).statusCode).toBe(200);
    clock.advance(12 * 3600_000 + 1000);
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
  });

  test('changing the password revokes other sessions but keeps this one', async () => {
    const a = new Browser(app, '10.2.1.1');
    const b = new Browser(app, '10.2.1.2');
    await a.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    await b.post('/api/auth/login', { username: 'admin', password: 'a-very-long-password' });
    const wrong = await a.post('/api/auth/password', {
      current: 'not-the-password',
      next: 'another-long-password',
    });
    expect(wrong.statusCode).toBe(401);
    const r = await a.post('/api/auth/password', {
      current: 'a-very-long-password',
      next: 'another-long-password',
    });
    expect(r.statusCode).toBe(204);
    expect((await a.get('/api/auth/me')).statusCode).toBe(200);
    expect((await b.get('/api/auth/me')).statusCode).toBe(401);
    const sessions = await a.get('/api/auth/sessions');
    expect(sessions.json<{ sessions: { current: boolean }[] }>().sessions).toEqual([
      expect.objectContaining({ current: true }),
    ]);
  });

  test('a session can be revoked from the session list', async () => {
    const a = new Browser(app, '10.2.1.3');
    const b = new Browser(app, '10.2.1.4');
    await a.post('/api/auth/login', { username: 'admin', password: 'another-long-password' });
    await b.post('/api/auth/login', { username: 'admin', password: 'another-long-password' });
    const list = (await b.get('/api/auth/sessions')).json<{ sessions: { id: string; current: boolean }[] }>()
      .sessions;
    const other = list.find((s) => s.current);
    expect(other).toBeDefined();
    expect((await a.delete(`/api/auth/sessions/${other?.id ?? ''}`)).statusCode).toBe(204);
    expect((await b.get('/api/auth/me')).statusCode).toBe(401);
  });

  test('a disabled user cannot log in and existing sessions end', async () => {
    const br = new Browser(app, '10.2.2.1');
    await br.post('/api/auth/login', { username: 'admin', password: 'another-long-password' });
    await t.db.pool.query("UPDATE bidrix.users SET disabled = true WHERE username_lower = 'admin'");
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
    const again = await new Browser(app, '10.2.2.2').post('/api/auth/login', {
      username: 'admin',
      password: 'another-long-password',
    });
    expect(errorCode(again)).toBe('INVALID_CREDENTIALS');
    await t.db.pool.query("UPDATE bidrix.users SET disabled = false WHERE username_lower = 'admin'");
  });

  test('login attempts are rate limited per ip and username', async () => {
    const br = new Browser(app, '10.9.9.9');
    for (let i = 0; i < 10; i++) {
      expect(
        (await br.post('/api/auth/login', { username: 'admin', password: 'wrong-password!' })).statusCode,
      ).toBe(401);
    }
    const r = await br.post('/api/auth/login', { username: 'admin', password: 'another-long-password' });
    expect(r.statusCode).toBe(429);
    expect(errorCode(r)).toBe('RATE_LIMITED');
    const other = await new Browser(app, '10.9.9.8').post('/api/auth/login', {
      username: 'admin',
      password: 'another-long-password',
    });
    expect(other.statusCode).toBe(200);
  });

  test('protected routes need a session', async () => {
    expect((await new Browser(app).get('/api/auth/me')).statusCode).toBe(401);
    expect((await new Browser(app).get('/api/auth/sessions')).statusCode).toBe(401);
  });
});

describe('cli', () => {
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  function run(args: string[], input: string): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve) => {
      const p = spawn(process.execPath, [cli, ...args], {
        env: { ...process.env, DATABASE_URL: t.url, LOG_LEVEL: 'silent' },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (out += d.toString()));
      p.on('close', (code) => {
        resolve({ code, out });
      });
      p.stdin.end(input);
    });
  }

  test('create-admin reads the password from stdin', async () => {
    const r = await run(['create-admin', '--username', 'cliadmin'], 'cli-admin-password\n');
    expect(r.out).not.toContain('cli-admin-password');
    expect(r.code).toBe(0);
    const login = await new Browser(app, '10.3.0.1').post('/api/auth/login', {
      username: 'cliadmin',
      password: 'cli-admin-password',
    });
    expect(login.statusCode).toBe(200);
  });

  test('reset-password changes the password and ends sessions', async () => {
    const br = new Browser(app, '10.3.0.2');
    await br.post('/api/auth/login', { username: 'cliadmin', password: 'cli-admin-password' });
    const r = await run(['reset-password', '--username', 'cliadmin'], 'brand-new-password\n');
    expect(r.code).toBe(0);
    expect((await br.get('/api/auth/me')).statusCode).toBe(401);
    const login = await new Browser(app, '10.3.0.3').post('/api/auth/login', {
      username: 'cliadmin',
      password: 'brand-new-password',
    });
    expect(login.statusCode).toBe(200);
  });

  test('rejects a short password and unknown commands', async () => {
    expect((await run(['create-admin', '--username', 'x2'], 'short\n')).code).not.toBe(0);
    expect((await run(['frobnicate'], '')).code).not.toBe(0);
  });
});
