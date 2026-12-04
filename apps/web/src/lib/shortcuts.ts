import { useEffect, useRef } from 'react';

export type ShortcutKey = 'Enter' | 'F' | 'D' | 'Space' | 'N' | 'U' | 'R' | '?' | 'Esc';

/** Alle Kürzel des Steuerpults – Quelle für die Hilfe. */
export const SHORTCUTS: readonly { key: ShortcutKey; labelKey: string }[] = [
  { key: 'Enter', labelKey: 'control.shortcut.enter' },
  { key: 'F', labelKey: 'control.shortcut.f' },
  { key: 'D', labelKey: 'control.shortcut.d' },
  { key: 'Space', labelKey: 'control.shortcut.space' },
  { key: 'N', labelKey: 'control.shortcut.n' },
  { key: 'U', labelKey: 'control.shortcut.u' },
  { key: 'R', labelKey: 'control.shortcut.r' },
  { key: '?', labelKey: 'control.shortcut.?' },
  { key: 'Esc', labelKey: 'control.shortcut.esc' },
];

export function normalizeKey(e: Pick<KeyboardEvent, 'key'>): ShortcutKey | null {
  if (e.key === ' ' || e.key === 'Spacebar') return 'Space';
  if (e.key === 'Escape') return 'Esc';
  if (e.key === 'Enter' || e.key === '?') return e.key;
  const k = e.key.toUpperCase();
  return k === 'F' || k === 'D' || k === 'N' || k === 'U' || k === 'R' ? k : null;
}

const TYPING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Sollen Kürzel dieses Ereignis ignorieren? Eingabefelder, offene Dialoge; auf Buttons nur Enter/Leertaste (native Aktivierung). */
export function shouldIgnore(e: KeyboardEvent, key: ShortcutKey): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return true;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest(TYPING)) return true;
  if ((key === 'Enter' || key === 'Space') && target?.closest('button, a, [role="button"], [role="switch"]'))
    return true;
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

/** Gibt ein Kürzel `false` zurück, hat es nichts ausgelöst: dann bleibt die Standardaktion (z. B. Scrollen) erhalten. */
export type ShortcutMap = Partial<Record<ShortcutKey, () => boolean | undefined>>;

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
      if (fn() !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
