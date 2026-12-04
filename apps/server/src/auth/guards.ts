import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../http/errors.ts';
import type { AuthUser, ResolvedSession } from './sessions.ts';

export const SESSION_COOKIE = 'bx_sid';

declare module 'fastify' {
  interface FastifyRequest {
    auth: ResolvedSession | null;
  }
}

export function passwordChangeRequired(): AppError {
  return new AppError(
    'PASSWORD_CHANGE_REQUIRED',
    403,
    'Bitte zuerst das Einmalpasswort durch ein eigenes Passwort ersetzen',
  );
}

/** Solange ein Einmalpasswort aktiv ist, darf das Konto nichts außer Passwortwechsel, Abmelden und `/me`. */
export function assertPasswordChanged(user: AuthUser): void {
  if (user.mustChangePassword) throw passwordChangeRequired();
}

/**
 * Angemeldete Sitzung. Konten mit `must_change_password` werden abgewiesen, außer die Route erlaubt es
 * ausdrücklich (`allowPendingPasswordChange`: `/api/auth/me` und `/api/auth/password`).
 */
export function currentAuth(
  req: FastifyRequest,
  opts: { allowPendingPasswordChange?: boolean } = {},
): ResolvedSession {
  if (!req.auth) throw new AppError('UNAUTHORIZED', 401, 'Anmeldung erforderlich');
  if (!opts.allowPendingPasswordChange) assertPasswordChanged(req.auth.user);
  return req.auth;
}

export async function requireUser(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  currentAuth(req);
  await Promise.resolve();
}

/** Wie requireUser, lässt aber Konten mit ausstehendem Passwortwechsel durch. */
export async function requireSession(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  currentAuth(req, { allowPendingPasswordChange: true });
  await Promise.resolve();
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (currentAuth(req).user.role !== 'admin') throw new AppError('FORBIDDEN', 403, 'Nur für Administratoren');
  await Promise.resolve();
}
