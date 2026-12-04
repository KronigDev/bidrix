import { and, eq, ne } from 'drizzle-orm';
import type { Db, Executor } from '../db/pool.ts';
import { sessions, users } from '../db/schema.ts';
import { hashToken, newToken } from './tokens.ts';

export interface SessionPolicy {
  idleHours: number;
  absoluteDays: number;
  now: () => number;
}

export interface AuthUser {
  id: string;
  username: string;
  role: 'admin' | 'moderator';
  mustChangePassword: boolean;
}

export interface ResolvedSession {
  user: AuthUser;
  session: { id: string; tokenHash: Buffer; csrf: string };
}

const TOUCH_INTERVAL_MS = 60_000;

export async function createSession(
  db: Db,
  policy: SessionPolicy,
  userId: string,
  userAgent: string | undefined,
): Promise<{ token: string; csrf: string; expiresAt: Date }> {
  const { token, hash } = newToken();
  const csrf = newToken().token;
  const now = new Date(policy.now());
  const expiresAt = new Date(now.getTime() + policy.absoluteDays * 86_400_000);
  await db.insert(sessions).values({
    tokenHash: hash,
    userId,
    csrf,
    userAgent: userAgent?.slice(0, 200) ?? null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });
  return { token, csrf, expiresAt };
}

export async function resolveSession(
  db: Db,
  policy: SessionPolicy,
  token: string | undefined,
): Promise<ResolvedSession | null> {
  if (!token || token.length > 100) return null;
  const hash = hashToken(token);
  const rows = await db
    .select({ s: sessions, u: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hash))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const now = policy.now();
  const idleExpired = row.s.lastSeenAt.getTime() + policy.idleHours * 3_600_000 < now;
  if (idleExpired || row.s.expiresAt.getTime() < now || row.u.disabled) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hash));
    return null;
  }
  if (now - row.s.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db
      .update(sessions)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(sessions.tokenHash, hash));
  }
  return {
    user: {
      id: row.u.id,
      username: row.u.username,
      role: row.u.role as AuthUser['role'],
      mustChangePassword: row.u.mustChangePassword,
    },
    session: { id: row.s.id, tokenHash: hash, csrf: row.s.csrf },
  };
}

export async function revokeSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function revokeSessionById(db: Db, userId: string, id: string): Promise<boolean> {
  const r = await db
    .delete(sessions)
    .where(and(eq(sessions.id, id), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  return r.length > 0;
}

export async function revokeAllForUser(db: Executor, userId: string, exceptHash?: Buffer): Promise<void> {
  await db
    .delete(sessions)
    .where(
      exceptHash
        ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, exceptHash))
        : eq(sessions.userId, userId),
    );
}

export async function listSessions(db: Db, userId: string, currentId: string) {
  const rows = await db
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      userAgent: sessions.userAgent,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.map((r) => ({ ...r, current: r.id === currentId }));
}
