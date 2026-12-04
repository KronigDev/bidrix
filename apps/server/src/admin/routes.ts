import { randomInt } from 'node:crypto';
import { and, count, desc, eq, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, currentAuth } from '../auth/guards.ts';
import { hashPassword } from '../auth/password.ts';
import { APP_VERSION } from '../auth/routes.ts';
import { PasswordSchema, UsernameSchema } from '../auth/schemas.ts';
import { revokeAllForUser } from '../auth/sessions.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/pool.ts';
import { gameHistory, gameSessions, instanceSettings, roomParticipants, rooms, users } from '../db/schema.ts';
import { HistoryQuery, historyItem } from '../history/routes.ts';
import { AppError } from '../http/errors.ts';
import { parseBody } from '../http/validate.ts';
import { audit } from './audit.ts';
import { getSettings, InstanceSettingsPatchSchema, updateSettings } from './settings.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const OTP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const COUNTED_TABLES = [
  'users',
  'question_sets',
  'questions',
  'rooms',
  'game_sessions',
  'game_events',
  'game_history',
] as const;

export function oneTimePassword(): string {
  return Array.from({ length: 16 }, () => OTP_ALPHABET[randomInt(OTP_ALPHABET.length)]).join('');
}

const CreateUserSchema = z.strictObject({
  username: UsernameSchema,
  role: z.enum(['admin', 'moderator']),
  password: PasswordSchema.optional(),
});
const PatchUserSchema = z.strictObject({
  username: UsernameSchema.optional(),
  role: z.enum(['admin', 'moderator']).optional(),
  disabled: z.boolean().optional(),
});

export interface AdminDeps {
  db: Db;
  config: Config;
  now: () => number;
  stats: () => { connectedSockets: number };
  onRoomClosed: (roomId: string, actorUserId: string) => Promise<void>;
}

function uuidParam(id: string, what: string): string {
  if (!UUID.test(id)) throw new AppError('NOT_FOUND', 404, `${what} nicht gefunden`);
  return id;
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err.code === '23505' || err.cause?.code === '23505';
}

const publicUser = {
  id: users.id,
  username: users.username,
  role: users.role,
  disabled: users.disabled,
  mustChangePassword: users.mustChangePassword,
  createdAt: users.createdAt,
};

export function registerAdmin(app: FastifyInstance, deps: AdminDeps): void {
  const { db, config } = deps;

  void app.register((scope, _opts, done) => {
    scope.addHook('preHandler', requireAdmin);

    scope.get('/api/admin/users', async () => ({
      users: await db.select(publicUser).from(users).orderBy(users.usernameLower),
    }));

    scope.post('/api/admin/users', async (req, reply) => {
      const body = parseBody(CreateUserSchema, req.body);
      const otp = body.password ? null : oneTimePassword();
      try {
        const [u] = await db
          .insert(users)
          .values({
            username: body.username,
            usernameLower: body.username.toLowerCase(),
            passwordHash: await hashPassword(body.password ?? otp ?? ''),
            role: body.role,
            mustChangePassword: otp !== null,
          })
          .returning(publicUser);
        await audit(db, currentAuth(req).user.id, 'user.create', u?.id);
        return await reply.status(201).send({ user: u, ...(otp ? { oneTimePassword: otp } : {}) });
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Benutzername ist bereits vergeben');
        throw e;
      }
    });

    scope.patch<{ Params: { id: string } }>('/api/admin/users/:id', async (req) => {
      const id = uuidParam(req.params.id, 'Benutzer');
      const body = parseBody(PatchUserSchema, req.body);
      const actor = currentAuth(req).user.id;
      try {
        const updated = await db.transaction(async (tx) => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bidrix_admins'))`);
          const [target] = await tx.select().from(users).where(eq(users.id, id)).for('update');
          if (!target) throw new AppError('NOT_FOUND', 404, 'Benutzer nicht gefunden');
          const losesAdmin =
            target.role === 'admin' &&
            !target.disabled &&
            (body.role === 'moderator' || body.disabled === true);
          if (losesAdmin) {
            const [others] = await tx
              .select({ n: count() })
              .from(users)
              .where(and(eq(users.role, 'admin'), eq(users.disabled, false), ne(users.id, id)));
            if ((others?.n ?? 0) === 0) {
              throw new AppError(
                'LAST_ADMIN',
                409,
                'Der letzte aktive Administrator kann nicht entfernt werden',
              );
            }
          }
          const [u] = await tx
            .update(users)
            .set({
              ...(body.username
                ? { username: body.username, usernameLower: body.username.toLowerCase() }
                : {}),
              ...(body.role ? { role: body.role } : {}),
              ...(body.disabled === undefined ? {} : { disabled: body.disabled }),
              updatedAt: new Date(deps.now()),
            })
            .where(eq(users.id, id))
            .returning(publicUser);
          if (body.disabled === true || body.role) await revokeAllForUser(tx, id);
          await audit(tx, actor, 'user.update', id);
          return u;
        });
        return { user: updated };
      } catch (e) {
        if (isUniqueViolation(e)) throw new AppError('CONFLICT', 409, 'Benutzername ist bereits vergeben');
        throw e;
      }
    });

    scope.post<{ Params: { id: string } }>('/api/admin/users/:id/reset-password', async (req) => {
      const id = uuidParam(req.params.id, 'Benutzer');
      const otp = oneTimePassword();
      const [u] = await db
        .update(users)
        .set({
          passwordHash: await hashPassword(otp),
          mustChangePassword: true,
          updatedAt: new Date(deps.now()),
        })
        .where(eq(users.id, id))
        .returning({ id: users.id });
      if (!u) throw new AppError('NOT_FOUND', 404, 'Benutzer nicht gefunden');
      await revokeAllForUser(db, id);
      await audit(db, currentAuth(req).user.id, 'user.reset_password', id);
      return { oneTimePassword: otp };
    });

    scope.delete<{ Params: { id: string } }>('/api/admin/users/:id/sessions', async (req, reply) => {
      const id = uuidParam(req.params.id, 'Benutzer');
      await revokeAllForUser(db, id);
      await audit(db, currentAuth(req).user.id, 'user.revoke_sessions', id);
      return reply.status(204).send();
    });

    scope.get('/api/admin/rooms', async () => {
      const rows = await db
        .select({
          id: rooms.id,
          code: rooms.code,
          name: rooms.name,
          status: rooms.status,
          locked: rooms.locked,
          createdAt: rooms.createdAt,
          host: users.username,
          participants: sql<number>`(select count(*)::int from ${roomParticipants} p where p.room_id = ${rooms.id} and p.kicked_at is null)`,
          phase: sql<
            string | null
          >`(select g.state->>'phase' from ${gameSessions} g where g.room_id = ${rooms.id} and g.status = 'active')`,
        })
        .from(rooms)
        .innerJoin(users, eq(users.id, rooms.hostUserId))
        .where(ne(rooms.status, 'closed'))
        .orderBy(desc(rooms.createdAt));
      return { rooms: rows };
    });

    scope.post<{ Params: { id: string } }>('/api/admin/rooms/:id/close', async (req, reply) => {
      const id = uuidParam(req.params.id, 'Raum');
      const actor = currentAuth(req).user.id;
      const [r] = await db
        .update(rooms)
        .set({ status: 'closed', closedAt: new Date(deps.now()), updatedAt: new Date(deps.now()) })
        .where(and(eq(rooms.id, id), ne(rooms.status, 'closed')))
        .returning({ id: rooms.id });
      if (!r) throw new AppError('NOT_FOUND', 404, 'Raum nicht gefunden');
      await deps.onRoomClosed(id, actor);
      await audit(db, actor, 'room.close', id);
      return reply.status(204).send();
    });

    scope.get('/api/admin/settings', async () => ({ settings: await getSettings(db, config) }));
    scope.put('/api/admin/settings', async (req) => {
      const patch = parseBody(InstanceSettingsPatchSchema, req.body);
      const settings = await updateSettings(db, config, patch);
      await audit(db, currentAuth(req).user.id, 'settings.update');
      return { settings };
    });

    scope.get('/api/admin/system', async () => {
      const size = await db.execute<{ n: string }>(
        sql`select pg_database_size(current_database())::text as n`,
      );
      const tableCounts: Record<string, number> = {};
      for (const table of COUNTED_TABLES) {
        const r = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier('bidrix')}.${sql.identifier(table)}`,
        );
        tableCounts[table] = r.rows[0]?.n ?? 0;
      }
      const [hb] = await db
        .select({ at: instanceSettings.lastHeartbeatAt })
        .from(instanceSettings)
        .where(eq(instanceSettings.id, 1));
      const [active] = await db.select({ n: count() }).from(rooms).where(ne(rooms.status, 'closed'));
      return {
        dbSizeBytes: Number(size.rows[0]?.n ?? 0),
        tableCounts,
        activeRooms: active?.n ?? 0,
        connectedSockets: deps.stats().connectedSockets,
        uptimeSeconds: Math.round(process.uptime()),
        version: APP_VERSION,
        heartbeatAt: hb?.at ?? null,
      };
    });

    scope.get('/api/admin/history', async (req) => {
      const q = parseBody(HistoryQuery, req.query);
      const items = await db
        .select(historyItem)
        .from(gameHistory)
        .leftJoin(users, eq(users.id, gameHistory.hostUserId))
        .orderBy(desc(gameHistory.playedAt))
        .limit(q.limit)
        .offset(q.offset);
      return { items };
    });

    scope.delete<{ Params: { id: string } }>('/api/admin/history/:id', async (req, reply) => {
      const id = uuidParam(req.params.id, 'Eintrag');
      const r = await db.delete(gameHistory).where(eq(gameHistory.id, id)).returning({ id: gameHistory.id });
      if (r.length === 0) throw new AppError('NOT_FOUND', 404, 'Eintrag nicht gefunden');
      await audit(db, currentAuth(req).user.id, 'history.delete', id);
      return reply.status(204).send();
    });

    done();
  });
}
