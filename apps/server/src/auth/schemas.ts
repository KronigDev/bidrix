import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_MIN } from './password.ts';

export const UsernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[\p{L}\p{N}_.-]+$/u, 'Nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich');
export const PasswordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);
export const LoginSchema = z.strictObject({
  username: z.string().max(40),
  password: z.string().max(PASSWORD_MAX),
});
export const SetupSchema = z.strictObject({
  token: z.string().max(100),
  username: UsernameSchema,
  password: PasswordSchema,
});
export const PasswordChangeSchema = z.strictObject({
  current: z.string().max(PASSWORD_MAX),
  next: PasswordSchema,
});
