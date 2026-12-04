import { and, count, eq, gt, isNull, or } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { assertPasswordChanged } from '../auth/guards.ts';
import type { AuthUser } from '../auth/sessions.ts';
import { hashToken, newToken } from '../auth/tokens.ts';
import type { Db } from '../db/pool.ts';
import { apiTokens, users } from '../db/schema.ts';
import { AppError } from '../http/errors.ts';

/**
 * Persönliche API-Tokens für Assistenten und Skripte (Spec §11).
 * Format `bxp_` + 32 Byte base64url; gespeichert wird nur der SHA-256-Hash.
 */
export const API_SCOPES = ['question-sets:read', 'question-sets:write'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const TOKEN_PREFIX = 'bxp_';
export const MAX_ACTIVE_TOKENS = 20;
const TOUCH_INTERVAL_MS = 60_000;

export const CreateTokenSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(API_SCOPES)).min(1).max(API_SCOPES.length),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
});
export type CreateTokenInput = z.infer<typeof CreateTokenSchema>;

export interface BearerContext {
  user: AuthUser;
  scopes: ApiScope[];
  tokenId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    bearer: BearerContext | null;
  }
}

function activeWhere(now: Date) {
  return and(isNull(apiTokens.revokedAt), or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, now)));
}

export async function createApiToken(
  db: Db,
  userId: string,
  input: CreateTokenInput,
  now: number,
): Promise<{ id: string; token: string }> {
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (expiresAt && expiresAt.getTime() <= now) {
    throw new AppError('VALIDATION', 400, 'Das Ablaufdatum muss in der Zukunft liegen');
  }
  return db.transaction(async (tx) => {
    const [active] = await tx
      .select({ n: count() })
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), activeWhere(new Date(now))));
    if ((active?.n ?? 0) >= MAX_ACTIVE_TOKENS) {
      throw new AppError(
        'TOKEN_LIMIT',
        409,
        `Höchstens ${String(MAX_ACTIVE_TOKENS)} aktive Tokens pro Benutzer`,
      );
    }
    const { token, hash } = newToken(TOKEN_PREFIX);
    const [row] = await tx
      .insert(apiTokens)
      .values({
        userId,
        name: input.name,
        tokenHash: hash,
        scopes: [...new Set(input.scopes)],
        expiresAt,
        createdAt: new Date(now),
      })
      .returning({ id: apiTokens.id });
    return { id: row?.id ?? '', token };
  });
}

export async function listApiTokens(db: Db, userId: string) {
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      scopes: apiTokens.scopes,
      createdAt: apiTokens.createdAt,
      expiresAt: apiTokens.expiresAt,
      lastUsedAt: apiTokens.lastUsedAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(apiTokens.createdAt);
}

export async function revokeApiToken(db: Db, userId: string, id: string, now: number): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/u.test(id)) return false;
  const r = await db
    .update(apiTokens)
    .set({ revokedAt: new Date(now) })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  return r.length > 0;
}

export function bearerToken(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (typeof h !== 'string') return null;
  const m = /^Bearer\s+(\S{1,200})$/u.exec(h);
  return m?.[1] ?? null;
}

export async function resolveBearer(
  db: Db,
  token: string | null,
  now: number,
): Promise<BearerContext | null> {
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  const [row] = await db
    .select({ t: apiTokens, u: users })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), activeWhere(new Date(now))))
    .limit(1);
  if (!row || row.u.disabled) return null;
  if (!row.t.lastUsedAt || now - row.t.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    await db
      .update(apiTokens)
      .set({ lastUsedAt: new Date(now) })
      .where(eq(apiTokens.id, row.t.id));
  }
  return {
    tokenId: row.t.id,
    scopes: row.t.scopes.filter((s): s is ApiScope => (API_SCOPES as readonly string[]).includes(s)),
    user: {
      id: row.u.id,
      username: row.u.username,
      role: row.u.role as AuthUser['role'],
      mustChangePassword: row.u.mustChangePassword,
    },
  };
}

export function requireScope(scope: ApiScope) {
  return async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!req.bearer)
      throw new AppError(
        'UNAUTHORIZED',
        401,
        'Gültiges API-Token erforderlich (Authorization: Bearer bxp_…)',
      );
    // Ein Konto mit Einmalpasswort darf auch über bestehende Tokens nichts tun, bis das Passwort geändert ist.
    assertPasswordChanged(req.bearer.user);
    if (!req.bearer.scopes.includes(scope)) {
      throw new AppError('INSUFFICIENT_SCOPE', 403, `Dieses Token hat nicht den Scope ${scope}`);
    }
    await Promise.resolve();
  };
}
