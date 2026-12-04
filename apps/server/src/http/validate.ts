import type { z } from 'zod';
import { AppError } from './errors.ts';

/** Validiert Eingaben mit Zod; Fehler werden als 400 mit Feldpfaden gemeldet (ohne Werte). */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new AppError(
      'VALIDATION',
      400,
      'Ungültige Eingabe',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}
