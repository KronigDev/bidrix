/** Gleiches Alphabet wie der Server: ohne 0/O, 1/I/L. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

/** Großbuchstaben, nur gültige Zeichen, höchstens 6. */
export function normalizeCodeInput(raw: string): string {
  return Array.from(raw.toUpperCase())
    .filter((c) => ROOM_CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, ROOM_CODE_LENGTH);
}

export function isCompleteCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH;
}

export function randomSeed(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => n.toString(36)).join('');
}
