import type { TFunction } from 'i18next';
import { ApiError } from './api.ts';

/** Fehlercodes, die der Client selbst erzeugt (Netzwerk, ausbleibende Socket-Bestätigung, Unbekanntes). */
export const CLIENT_ERROR_CODES = ['UNKNOWN', 'NETWORK', 'TIMEOUT'] as const;

/** Lokalisierte Meldung für einen Fehler; unbekannte Codes fallen auf eine allgemeine Meldung zurück. */
export function errorMessage(t: TFunction, err: unknown): string {
  const code =
    err instanceof ApiError
      ? err.code
      : typeof err === 'object' && err && 'code' in err
        ? String(err.code)
        : 'UNKNOWN';
  const key = `errors.${code}`;
  const text = t(key, { defaultValue: '' });
  return text || t('errors.UNKNOWN');
}
