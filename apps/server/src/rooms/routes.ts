import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentAuth, requireUser } from '../auth/guards.ts';
import type { Config } from '../config.ts';
import { AppError } from '../http/errors.ts';
import { parseBody } from '../http/validate.ts';
import type { Actor } from '../question-sets/service.ts';
import {
  CreateRoomSchema,
  JoinSchema,
  participantCookie,
  type RoomService,
  UpdateRoomSchema,
  UUID,
} from './service.ts';
import {
  AssignTeamSchema,
  CreateGuestSchema,
  CreateTeamSchema,
  DeleteTeamSchema,
  type TeamService,
  UpdateTeamSchema,
} from './teams.ts';

const RotateLinkSchema = z.strictObject({ kind: z.enum(['spectate', 'display']) });

type IdParams = { Params: { id: string } };
type TeamParams = { Params: { id: string; teamId: string } };
type ParticipantParams = { Params: { id: string; pid: string } };
type CodeParams = { Params: { code: string } };
type RoomParams = { Params: { roomId: string } };
type TokenParams = { Params: { token: string } };

const LockBody = z.strictObject({ locked: z.boolean() });
const RestartBody = z.strictObject({ questionSetId: z.uuid().optional() }).default({});

function actorOf(req: FastifyRequest): Actor {
  const { user } = currentAuth(req);
  return { id: user.id, role: user.role };
}

export function registerRooms(
  app: FastifyInstance,
  rooms: RoomService,
  teams: TeamService,
  config: Config,
): void {
  // Host-Routen
  void app.register((s, _o, done) => {
    s.addHook('preHandler', requireUser);
    s.get('/api/rooms', async (req) => ({ rooms: await rooms.listRooms(actorOf(req)) }));
    // Spielvorgaben der Instanz als Startwerte für „Raum erstellen“.
    s.get('/api/game-defaults', async () => ({ config: await rooms.gameDefaults() }));
    s.post('/api/rooms', async (req, reply) => {
      const room = await rooms.createRoom(actorOf(req), parseBody(CreateRoomSchema, req.body));
      return reply.status(201).send({ room: rooms.describe(room) });
    });
    s.get<IdParams>('/api/rooms/:id', (req) => rooms.detail(actorOf(req), req.params.id));
    s.patch<IdParams>('/api/rooms/:id', async (req) => {
      await rooms.updateRoom(actorOf(req), req.params.id, parseBody(UpdateRoomSchema, req.body));
      return { ok: true };
    });
    s.post<IdParams>('/api/rooms/:id/invitation/rotate', async (req) => ({
      code: await rooms.rotateInvitation(actorOf(req), req.params.id),
    }));
    s.post<IdParams>('/api/rooms/:id/links/rotate', async (req) => {
      const body = parseBody(RotateLinkSchema, req.body);
      return { token: await rooms.rotateLink(actorOf(req), req.params.id, body.kind) };
    });
    s.post<IdParams>('/api/rooms/:id/lock', async (req) => {
      const { locked } = parseBody(LockBody, req.body);
      await rooms.setLocked(actorOf(req), req.params.id, locked);
      return { locked };
    });
    s.post<IdParams>('/api/rooms/:id/close', async (req, reply) => {
      await rooms.closeRoom(actorOf(req), req.params.id);
      return reply.status(204).send();
    });
    s.post<IdParams>('/api/rooms/:id/restart', async (req) => {
      const body = parseBody(RestartBody, req.body ?? {});
      await rooms.restartGame(actorOf(req), req.params.id, body.questionSetId);
      return { ok: true };
    });
    // Teams und Gastspieler: Datenbank und Spielzustand ändern sich gemeinsam (siehe TeamService).
    s.post<IdParams>('/api/rooms/:id/teams', async (req, reply) => {
      const body = parseBody(CreateTeamSchema, req.body);
      return reply.status(201).send(await teams.createTeam(actorOf(req), req.params.id, body));
    });
    s.patch<TeamParams>('/api/rooms/:id/teams/:teamId', async (req) => {
      const body = parseBody(UpdateTeamSchema, req.body);
      return teams.updateTeam(actorOf(req), req.params.id, req.params.teamId, body);
    });
    s.delete<TeamParams>('/api/rooms/:id/teams/:teamId', async (req) => {
      const body = parseBody(DeleteTeamSchema, req.body ?? {});
      return teams.deleteTeam(actorOf(req), req.params.id, req.params.teamId, body);
    });
    s.post<IdParams>('/api/rooms/:id/participants', async (req, reply) => {
      const body = parseBody(CreateGuestSchema, req.body);
      return reply.status(201).send(await teams.addGuest(actorOf(req), req.params.id, body));
    });
    s.patch<ParticipantParams>('/api/rooms/:id/participants/:pid', async (req) => {
      const body = parseBody(AssignTeamSchema, req.body);
      return teams.assignTeam(actorOf(req), req.params.id, req.params.pid, body);
    });
    s.get<IdParams>('/api/rooms/:id/qr.svg', async (req, reply) => {
      const svg = await rooms.qrSvg(actorOf(req), req.params.id);
      return reply
        .header('content-type', 'image/svg+xml; charset=utf-8')
        .header('cache-control', 'no-store')
        .send(svg);
    });
    done();
  });

  // Öffentlicher Beitritt
  const joinLimit = { rateLimit: { max: 30, timeWindow: 60_000 } };
  app.get<CodeParams>('/api/join/:code', { config: joinLimit }, (req) => rooms.joinInfo(req.params.code));
  app.post<CodeParams>('/api/join/:code', { config: joinLimit }, async (req, reply) => {
    const body = parseBody(JoinSchema, req.body);
    const joined = await rooms.join(req.params.code, req.ip, body);
    void reply.setCookie(participantCookie(joined.room.id), joined.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      maxAge: 7 * 24 * 3600,
    });
    return reply.status(201).send({ roomId: joined.room.id, participantId: joined.participantId });
  });

  app.get<RoomParams>('/api/play/:roomId/me', async (req) => {
    const p = await rooms.participant(req.params.roomId, req.cookies[participantCookie(req.params.roomId)]);
    if (!p) throw new AppError('UNAUTHORIZED', 401, 'Nicht in diesem Raum angemeldet');
    return {
      participant: { id: p.id, name: p.displayName, avatarSeed: p.avatarSeed },
      roomId: p.roomId,
      roomName: await rooms.roomName(p.roomId),
    };
  });
  app.post<RoomParams>('/api/play/:roomId/leave', async (req, reply) => {
    // Fremde Raum-IDs landen nie im Cookie-Namen (ungültige Zeichen ließen das Setzen scheitern).
    if (!UUID.test(req.params.roomId)) return reply.status(204).send();
    const cookie = participantCookie(req.params.roomId);
    const p = await rooms.participant(req.params.roomId, req.cookies[cookie]);
    if (p) await rooms.leave(p);
    void reply.clearCookie(cookie, { path: '/' });
    return reply.status(204).send();
  });

  app.get<TokenParams>('/api/spectate/:token', (req) => rooms.byLinkToken('spectate', req.params.token));
  app.get<TokenParams>('/api/display/:token', (req) => rooms.displayInfo(req.params.token));
  app.get<TokenParams>('/api/display/:token/qr.svg', async (req, reply) => {
    const svg = await rooms.displayQrSvg(req.params.token);
    return reply
      .header('content-type', 'image/svg+xml; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(svg);
  });
}
