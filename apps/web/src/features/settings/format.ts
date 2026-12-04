/** Kleine Anzeigehelfer für Konto-, Verlaufs- und Verwaltungsansichten. */

export function formatDateTime(value: string | null | undefined, lang: string): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

export function formatDate(value: string | null | undefined, lang: string): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(d);
}

export function formatNumber(n: number, lang: string): string {
  return new Intl.NumberFormat(lang).format(n);
}

/** Binäre Größen, gerundet auf eine sinnvolle Stelle: 12 MB, 1,4 GB. */
export function formatBytes(bytes: number, lang: string): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = v >= 10 || i === 0 ? 0 : 1;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(v)} ${units[i] ?? 'B'}`;
}

/** Browser und Betriebssystem aus dem User-Agent – nur zur Wiedererkennung, nicht zur Sicherheit. */
export function describeAgent(ua: string | null | undefined): { browser: string; os: string } | null {
  if (!ua) return null;
  const browser = /Edg\//u.test(ua)
    ? 'Edge'
    : /OPR\//u.test(ua)
      ? 'Opera'
      : /Firefox\//u.test(ua)
        ? 'Firefox'
        : /Chrome\//u.test(ua)
          ? 'Chrome'
          : /Safari\//u.test(ua)
            ? 'Safari'
            : null;
  const os = /iPhone|iPad|iPod/u.test(ua)
    ? 'iOS'
    : /Android/u.test(ua)
      ? 'Android'
      : /Windows/u.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/u.test(ua)
          ? 'macOS'
          : /CrOS/u.test(ua)
            ? 'ChromeOS'
            : /Linux/u.test(ua)
              ? 'Linux'
              : null;
  if (!browser || !os) return null;
  return { browser, os };
}
