import { cx } from './cx.ts';

/** FNV-1a 32 bit – stabil über Sitzungen und Geräte. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Plakettenfarben: die dunklen Teamtöne (ink, hell) – alle mit weißer Schrift ≥ 5,9:1. Kein Gebotsorange. */
export const AVATAR_FIELDS = [
  '#8A2E2A',
  '#1F64B0',
  '#4C6E10',
  '#6B47C9',
  '#855C00',
  '#0F6E63',
  '#AD2D72',
  '#4E5A66',
] as const;
const FIELDS = AVATAR_FIELDS;

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0] ?? '')[0] ?? '';
  const second = parts.length > 1 ? (Array.from(parts[parts.length - 1] ?? '')[0] ?? '') : '';
  return (first + second).toLocaleUpperCase();
}

/** Spieler-Plakette: Farbfeld + Muster aus dem Seed, Initialen als Text. Keine Bilder. */
export function Avatar({
  seed,
  name,
  size = 32,
  className,
}: {
  seed: string;
  name: string;
  size?: number;
  className?: string;
}) {
  const h = hashSeed(seed);
  const field = FIELDS[h % FIELDS.length] ?? FIELDS[0];
  const pattern = (h >>> 3) % 4;
  const angle = ((h >>> 5) % 4) * 45;
  const label = initials(name);
  return (
    <span
      className={cx(
        'relative inline-grid shrink-0 place-items-center overflow-hidden rounded-sm font-semibold text-white select-none',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * (label.length > 1 ? 0.36 : 0.44)),
        background: field,
      }}
      aria-hidden
    >
      <svg viewBox="0 0 32 32" className="absolute inset-0 size-full opacity-25" aria-hidden>
        <g transform={`rotate(${String(angle)} 16 16)`} stroke="#fff" strokeWidth="2" fill="none">
          {pattern === 0 ? <path d="M-8 8H40M-8 20H40M-8 32H40" /> : null}
          {pattern === 1 ? <path d="M4 -8V40M16 -8V40M28 -8V40" strokeWidth="1.5" /> : null}
          {pattern === 2 ? <circle cx="30" cy="30" r="14" /> : null}
          {pattern === 3 ? <path d="M-4 36L36 -4M8 40L40 8" /> : null}
        </g>
      </svg>
      <span className="relative">{label}</span>
    </span>
  );
}
