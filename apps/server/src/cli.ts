import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { ensureSetupToken } from './auth/bootstrap.ts';
import { hashPassword } from './auth/password.ts';
import { PasswordSchema, UsernameSchema } from './auth/schemas.ts';
import { revokeAllForUser } from './auth/sessions.ts';
import { createDb } from './db/pool.ts';
import { users } from './db/schema.ts';

const USAGE = `Bidrix-Verwaltung
  create-admin --username <name>    legt einen Administrator an (Passwort über stdin)
  reset-password --username <name>  setzt ein neues Passwort (über stdin) und beendet alle Sitzungen
  setup-token                       erzeugt ein neues Setup-Token, solange kein Administrator existiert`;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Liest eine Zeile von stdin; im Terminal ohne Echo. */
async function readSecret(prompt: string): Promise<string> {
  const tty = process.stdin.isTTY;
  let muted = false;
  const output = new Writable({
    write(chunk: Buffer, _enc, cb) {
      if (!muted) process.stderr.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output: tty ? output : undefined, terminal: tty });
  if (tty) process.stderr.write(prompt);
  muted = true;
  const line = await new Promise<string>((resolve) => {
    rl.once('line', resolve);
    rl.once('close', () => {
      resolve('');
    });
  });
  rl.close();
  if (tty) process.stderr.write('\n');
  return line.replace(/\r$/u, '');
}

function fail(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  const url = process.env.DATABASE_URL;
  if (!cmd || !['create-admin', 'reset-password', 'setup-token'].includes(cmd)) fail(USAGE);
  if (!url) fail('DATABASE_URL ist nicht gesetzt');
  const database = createDb(url, { max: 1 });
  try {
    if (cmd === 'setup-token') {
      const token = await ensureSetupToken({
        db: database,
        dataDir: process.env.DATA_DIR ?? './data',
        log: { info: () => undefined, warn: () => undefined },
        now: Date.now,
      });
      if (!token) fail('Es existiert bereits ein Administrator – kein Setup-Token nötig.');
      process.stdout.write(`${token}\n`);
      return;
    }
    const username = UsernameSchema.safeParse(arg('--username'));
    if (!username.success) fail('Ungültiger oder fehlender --username');
    const password = PasswordSchema.safeParse(await readSecret('Passwort: '));
    if (!password.success) fail('Das Passwort muss 10 bis 200 Zeichen lang sein.');
    const hash = await hashPassword(password.data);
    const lower = username.data.toLowerCase();
    if (cmd === 'create-admin') {
      const existing = await database.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.usernameLower, lower));
      if (existing.length > 0) fail('Benutzername ist bereits vergeben.');
      await database.db
        .insert(users)
        .values({ username: username.data, usernameLower: lower, passwordHash: hash, role: 'admin' });
      process.stdout.write(`Administrator „${username.data}“ angelegt.\n`);
    } else {
      const [u] = await database.db
        .update(users)
        .set({ passwordHash: hash, disabled: false, updatedAt: new Date() })
        .where(eq(users.usernameLower, lower))
        .returning({ id: users.id });
      if (!u) fail('Benutzer nicht gefunden.');
      await revokeAllForUser(database.db, u.id);
      process.stdout.write('Passwort gesetzt, alle Sitzungen beendet.\n');
    }
  } finally {
    await database.close();
  }
}

await main();
