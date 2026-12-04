import { createHash, randomBytes } from 'node:crypto';

/** Zufälliges Geheimnis (256 Bit) und sein SHA-256-Hash; nur der Hash wird gespeichert. */
export function newToken(prefix = ''): { token: string; hash: Buffer } {
  const token = prefix + randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
