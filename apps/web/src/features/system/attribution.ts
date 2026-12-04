import licenseText from '../../../../../LICENSE?raw';
import type { Instance } from '../../lib/queries.ts';

/** Der mitgelieferte Lizenztext (Repo-Wurzel `LICENSE`), unverändert gebündelt – kein externer Abruf. */
export const LICENSE_TEXT: string = licenseText;

const COPYRIGHT = /^Copyright \(c\) (\d{4}) (.+)$/mu.exec(licenseText);

/** Jahr und Rechteinhaber aus dem Copyright-Hinweis der Lizenz (Quelle der Wahrheit, siehe AUTHORS.md). */
export const COPYRIGHT_YEAR = COPYRIGHT?.[1] ?? '';
export const COPYRIGHT_HOLDER = COPYRIGHT?.[2]?.trim() ?? '';

/** Nur echte http(s)-Adressen werden verlinkt; alles andere aus der Konfiguration bleibt Text bzw. entfällt. */
export function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

export interface Attribution {
  /** Rechteinhaber laut `LICENSE` – für die ©-Zeile, unabhängig von der Konfiguration. */
  holder: string;
  /** `AUTHOR_NAME` der Instanz, sonst der Rechteinhaber aus der Lizenz. */
  author: string;
  authorUrl: string | null;
  /** Nur gesetzt, wenn `REPOSITORY_URL` konfiguriert ist – Bidrix erfindet keine Adresse. */
  repositoryUrl: string | null;
  year: string;
}

export function attributionOf(instance: Instance | undefined): Attribution {
  return {
    holder: COPYRIGHT_HOLDER,
    author: instance?.authorName.trim() || COPYRIGHT_HOLDER,
    authorUrl: safeUrl(instance?.authorUrl),
    repositoryUrl: safeUrl(instance?.repositoryUrl),
    year: COPYRIGHT_YEAR,
  };
}

/** Anzeigeform der Repository-Adresse ohne Schema und abschließenden Schrägstrich. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//u, '').replace(/\/$/u, '');
}
