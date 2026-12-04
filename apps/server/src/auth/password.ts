import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/** Argon2id nach OWASP-Empfehlung (m=19 MiB, t=2, p=1), als PHC-String gespeichert. */
export const ARGON2 = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/u;

function derive(
  password: string,
  salt: Buffer,
  m: number,
  t: number,
  p: number,
  len: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      { message: password, nonce: salt, memory: m, passes: t, parallelism: p, tagLength: len },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
}

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/u, '');

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(
    password,
    salt,
    ARGON2.memory,
    ARGON2.passes,
    ARGON2.parallelism,
    ARGON2.tagLength,
  );
  return `$argon2id$v=19$m=${String(ARGON2.memory)},t=${String(ARGON2.passes)},p=${String(ARGON2.parallelism)}$${b64(salt)}$${b64(key)}`;
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  const m = PHC.exec(hash);
  if (!m) return false;
  const [, mem, t, p, salt, key] = m;
  const expected = Buffer.from(key ?? '', 'base64');
  const memory = Number(mem);
  if (memory > 262_144 || Number(t) > 10 || Number(p) > 4 || expected.length < 16) return false;
  const actual = await derive(
    password,
    Buffer.from(salt ?? '', 'base64'),
    memory,
    Number(t),
    Number(p),
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/** Konstante Arbeit für unbekannte Benutzer, damit die Antwortzeit keine Konten verrät. */
let dummy: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<false> {
  dummy ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(await dummy, password);
  return false;
}
