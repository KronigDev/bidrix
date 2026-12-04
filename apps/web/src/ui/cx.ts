import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [
        'accent',
        'accent-fg',
        'accent-hover',
        'accent-ink',
        'accent-soft',
        'bg',
        'board',
        'board-ink',
        'board-muted',
        'danger',
        'danger-soft',
        'faint',
        'focus',
        'ink',
        'line',
        'line-strong',
        'state',
        'muted',
        'plate',
        'success',
        'success-soft',
        'surface',
        'surface-2',
        'warning',
        'warning-soft',
      ],
      font: ['display', 'sans', 'mono'],
      shadow: ['pop'],
    },
  },
});

/** Klassen zusammensetzen, falsy-Werte ignorieren; spätere Tailwind-Klassen überschreiben widersprechende frühere. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return merge(parts.filter(Boolean).join(' '));
}
