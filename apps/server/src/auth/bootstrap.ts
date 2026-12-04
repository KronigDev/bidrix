import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Database, Executor } from '../db/pool.ts';
import { setupTokens, users } from '../db/schema.ts';
import { hashToken, newToken } from './tokens.ts';

export const SETUP_TOKEN_FILE = 'setup-token.txt';
export const SETUP_TOKEN_TTL_MS = 60 * 60_000;

export interface BootstrapDeps {
  db: Pick<Database, 'db'>;
  dataDir: string;
  log: { info(msg: string): void; warn(msg: string): void };
  now: () => number;
}

export async function adminExists(db: Database['db']): Promise<boolean> {
  const r = await db.select({ id: users.id }).from(users).where(eq(users.role, 'admin')).limit(1);
  return r.length > 0;
}

/**
 * Erzeugt ein einmaliges Setup-Token, solange kein Administrator existiert.
 * Klartext nur in DATA_DIR/setup-token.txt (0600) und im Startlog; in der DB nur der Hash.
 */
export async function ensureSetupToken(deps: BootstrapDeps): Promise<string | null> {
  const { db } = deps.db;
  const file = join(deps.dataDir, SETUP_TOKEN_FILE);
  if (await adminExists(db)) {
    await rm(file, { force: true });
    return null;
  }
  const { token, hash } = newToken();
  const now = deps.now();
  await db.transaction(async (tx) => {
    await tx.delete(setupTokens);
    await tx.insert(setupTokens).values({
      tokenHash: hash,
      expiresAt: new Date(now + SETUP_TOKEN_TTL_MS),
      createdAt: new Date(now),
    });
  });
  await mkdir(deps.dataDir, { recursive: true });
  await writeFile(file, `${token}\n`, { mode: 0o600 });
  deps.log.info(`Setup-Token: ${token} (60 Minuten gültig, auch in ${file})`);
  return token;
}

/** Verbraucht das Setup-Token atomar; liefert false bei falschem, benutztem oder abgelaufenem Token. */
export async function consumeSetupToken(tx: Executor, token: string, now: number): Promise<boolean> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bidrix_setup'))`);
  const r = await tx
    .update(setupTokens)
    .set({ usedAt: new Date(now) })
    .where(
      and(
        eq(setupTokens.tokenHash, hashToken(token)),
        isNull(setupTokens.usedAt),
        gt(setupTokens.expiresAt, new Date(now)),
      ),
    )
    .returning({ h: setupTokens.tokenHash });
  return r.length > 0;
}
