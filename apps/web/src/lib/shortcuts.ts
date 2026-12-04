import { useEffect, useRef } from 'react';

export type ShortcutKey =
  'Digit' | 'Enter' | 'P' | 'R' | 'F' | 'D' | 'Z' | 'Space' | 'N' | 'ArrowUp' | 'ArrowDown' | '?' | 'Esc';

/** Alle Kürzel des Regiepults – Quelle für die Hilfe. `key` ist die Anzeige. */
export const SHORTCUTS: readonly { key: string; labelKey: string }[] = [
  { key: '0–9', labelKey: 'control.shortcut.digits' },
  { key: 'Enter', labelKey: 'control.shortcut.enter' },
  { key: 'P', labelKey: 'control.shortcut.p' },
  { key: 'R', labelKey: 'control.shortcut.r' },
  { key: 'F', labelKey: 'control.shortcut.f' },
  { key: 'D', labelKey: 'control.shortcut.d' },
  { key: '↑ ↓', labelKey: 'control.shortcut.arrows' },
  { key: 'Shift+Enter', labelKey: 'control.shortcut.shiftEnter' },
  { key: 'Z', labelKey: 'control.shortcut.z' },
  { key: 'Space', labelKey: 'control.shortcut.space' },
  { key: 'N', labelKey: 'control.shortcut.n' },
  { key: '?', labelKey: 'control.shortcut.?' },
  { key: 'Esc', labelKey: 'control.shortcut.esc' },
];

const LETTERS = new Set(['P', 'R', 'F', 'D', 'Z', 'N']);

export function normalizeKey(e: Pick<KeyboardEvent, 'key'>): ShortcutKey | null {
  if (e.key === ' ' || e.key === 'Spacebar') return 'Space';
  if (e.key === 'Escape') return 'Esc';
  if (e.key === 'Enter' || e.key === '?' || e.key === 'ArrowUp' || e.key === 'ArrowDown') return e.key;
  if (/^[0-9]$/u.test(e.key)) return 'Digit';
  const k = e.key.toUpperCase();
  return LETTERS.has(k) ? (k as ShortcutKey) : null;
}

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/**
 * Sollen Kürzel dieses Ereignis ignorieren? Eingabefelder (dort gilt nur die eigene Enter-Logik des Felds), offene
 * Dialoge und Menüs; auf Buttons und Optionen behalten Enter/Leertaste/Pfeile ihre native Wirkung.
 */
export function shouldIgnore(e: KeyboardEvent, key: ShortcutKey): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return true;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest(TYPING)) return true;
  if (
    (key === 'Enter' || key === 'Space') &&
    target?.closest('button, a, [role="button"], [role="switch"], [role="radio"]')
  )
    return true;
  if ((key === 'ArrowUp' || key === 'ArrowDown') && target?.closest('[role="radiogroup"], [role="menu"]'))
    return true;
  return document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null;
}

/**
 * Gibt ein Kürzel `false` zurück, hat es nichts ausgelöst: dann bleibt die Standardaktion (z. B. Scrollen) erhalten.
 * Das Ereignis wird mitgegeben (Ziffern brauchen die gedrückte Taste).
 */
export type ShortcutMap = Partial<Record<ShortcutKey, (e: KeyboardEvent) => boolean | undefined>>;

/** Globale Tastenkürzel; die Map darf sich jedes Rendern ändern. */
export function useShortcuts(map: ShortcutMap): void {
  const ref = useRef(map);
  useEffect(() => {
    ref.current = map;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = normalizeKey(e);
      if (!key || shouldIgnore(e, key)) return;
      const fn = ref.current[key];
      if (!fn) return;
      if (fn(e) !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
