import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './errors.ts';

export const CSRF_COOKIE = 'bx_csrf';
export const CSRF_HEADER = 'x-bidrix-csrf';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'blob:'],
  styleSrc: ["'self'"],
  scriptSrc: ["'self'"],
  connectSrc: ["'self'"],
  fontSrc: ["'self'"],
  mediaSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  baseUri: ["'none'"],
  formAction: ["'self'"],
};

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function requestOrigin(req: FastifyRequest): string | null {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin !== 'null') return origin;
  const ref = req.headers.referer;
  if (typeof ref === 'string') {
    try {
      return new URL(ref).origin;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * CSRF-Schutz für zustandsändernde API-Requests: exakte Origin und Double-Submit-Token.
 * Reine Bearer-Requests ohne Cookies sind ausgenommen, da der Browser sie nicht automatisch anhängt.
 */
export function csrfGuard(publicOrigin: string) {
  return async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    // Maßgeblich ist die gefundene Route, nicht die rohe URL: `/%61pi/…` erreicht dieselbe Route wie `/api/…`.
    const route = req.routeOptions.url ?? '';
    if (SAFE.has(req.method) || !(route.startsWith('/api/') || req.url.startsWith('/api/'))) return;
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ') && req.headers.cookie === undefined) return;
    if (requestOrigin(req) !== publicOrigin)
      throw new AppError('CSRF', 403, 'Ungültige Herkunft der Anfrage');
    const header = req.headers[CSRF_HEADER];
    const cookie = req.cookies[CSRF_COOKIE];
    if (typeof header !== 'string' || !cookie || !sameToken(header, cookie)) {
      throw new AppError('CSRF', 403, 'CSRF-Token fehlt oder ist ungültig');
    }
    await Promise.resolve();
  };
}
