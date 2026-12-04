import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotesAck } from '@bidrix/shared';
import { uuid } from './uuid.ts';

export interface NoteItem {
  id: string;
  text: string;
  used: boolean;
}

export const NOTE_MAX_CHARS = 200;
export const NOTES_MAX = 200;
const SAVE_DEBOUNCE_MS = 600;

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** Mehrzeiliges Einfügen: Zeilen/Tabs trennen, trimmen, Leere und Duplikate (auch zu bestehenden) verwerfen, kappen. */
export function parseLines(text: string, existing: NoteItem[]): string[] {
  const seen = new Set(existing.map((i) => norm(i.text)));
  const out: string[] = [];
  for (const raw of text.split(/[\r\n\t]+/u)) {
    const t = raw.trim().slice(0, NOTE_MAX_CHARS);
    if (!t || seen.has(norm(t))) continue;
    seen.add(norm(t));
    out.push(t);
  }
  return out;
}

/**
 * Lokal ist Quelle der Wahrheit; der Server ersetzt nur eine leere, unberührte Liste und liefert sonst nur
 * `used`-Markierungen. `touched`: der Spieler hat die Liste dieser Runde schon geändert (auch geleert).
 */
export function mergeServerNotes(local: NoteItem[], server: NoteItem[], touched = false): NoteItem[] {
  if (local.length === 0 && !touched) return server;
  const used = new Set(server.filter((i) => i.used).map((i) => i.id));
  return local.map((i) => (used.has(i.id) && !i.used ? { ...i, used: true } : i));
}

interface Stored {
  scope: string;
  items: NoteItem[];
  touched?: boolean;
}

const sameList = (a: NoteItem[], b: NoteItem[]) =>
  a.length === b.length &&
  a.every((x, i) => x.id === b[i]?.id && x.text === b[i].text && x.used === b[i].used);

const keyOf = (roomId: string) => `bidrix.notes.${roomId}`;

function load(roomId: string, scope: string): { items: NoteItem[]; touched: boolean } {
  try {
    const raw = sessionStorage.getItem(keyOf(roomId));
    const s = raw ? (JSON.parse(raw) as Stored) : null;
    return s && s.scope === scope && Array.isArray(s.items)
      ? { items: s.items, touched: s.touched === true }
      : { items: [], touched: false };
  } catch {
    return { items: [], touched: false };
  }
}

/** Scope der privaten Liste: Spiel + Runde, eine wiederholte Runde (`round.repeat`) zählt als neue Liste. */
export function notesScope(v: { gameId: string; roundNumber: number | null; roundRepeat?: number }): string {
  const base = `${v.gameId}:${String(v.roundNumber ?? 0)}`;
  return v.roundRepeat ? `${base}:r${String(v.roundRepeat)}` : base;
}

/** Löscht die lokal gespeicherte Liste eines Raums (Verlassen, Entfernen, Raum geschlossen). */
export function clearNotes(roomId: string): void {
  try {
    sessionStorage.removeItem(keyOf(roomId));
  } catch {
    /* Speicher gesperrt: nichts zu löschen */
  }
}

function store(roomId: string, scope: string, items: NoteItem[], touched: boolean): void {
  try {
    sessionStorage.setItem(keyOf(roomId), JSON.stringify({ scope, items, touched } satisfies Stored));
  } catch {
    /* Speicher voll oder gesperrt: Server bleibt Sicherung */
  }
}

export interface NotesSource {
  notesIn: NoteItem[] | null;
  saveNotes: (items: NoteItem[]) => Promise<NotesAck>;
  /** Darf der Spieler gerade Einträge ändern (Server-Projektion `me.notesEditable`)? */
  editable: boolean;
  /** Spiel + Runde, z. B. `${gameId}:${roundNumber}` – neue Runde = neue Liste. */
  scope: string;
}

export function useNotes(roomId: string, src: NotesSource) {
  const { notesIn, saveNotes, editable, scope } = src;
  const [state, setState] = useState(() => ({
    scope,
    ...load(roomId, scope),
    lastIn: null as NoteItem[] | null,
    /** Server kennt den lokalen Stand nicht (z. B. nach Wiederverbindung): einmal speichern. */
    resync: false,
  }));
  const [saving, setSaving] = useState(false);
  const [lock, setLock] = useState({ server: false, editable });
  const dirty = useRef(false);
  const saveRef = useRef(saveNotes);
  useEffect(() => {
    saveRef.current = saveNotes;
  }, [saveNotes]);

  // Abgeleiteter Zustand während des Renderns (statt Effekte): neue Runde, neuer Server-Stand, Sperre aufgehoben.
  // Bei Rundenwechsel gilt eine noch anliegende Serverliste als verbraucht – sie gehört zur alten Runde.
  if (state.scope !== scope) setState({ scope, ...load(roomId, scope), lastIn: notesIn, resync: false });
  else if (notesIn && notesIn !== state.lastIn) {
    const merged = mergeServerNotes(state.items, notesIn, state.touched);
    setState({ ...state, items: merged, lastIn: notesIn, resync: !sameList(merged, notesIn) });
  }
  if (lock.editable !== editable) setLock({ server: editable ? false : lock.server, editable });
  const items = state.scope === scope ? state.items : [];
  const serverLocked = lock.server;

  useEffect(() => {
    store(roomId, state.scope, state.items, state.touched);
  }, [roomId, state.scope, state.items, state.touched]);

  const locked = !editable || serverLocked;

  const itemsRef = useRef(state.items);
  const resyncRef = useRef(state.resync);
  useEffect(() => {
    itemsRef.current = state.items;
    resyncRef.current = state.resync;
  }, [state.items, state.resync]);

  const pending = useRef<Promise<boolean> | null>(null);

  /**
   * Speichert den aktuellen Stand sofort, falls etwas aussteht; wartet vorher auf ein laufendes Speichern.
   * Ergebnis: true, wenn der Server den Stand kennt. Ein gescheitertes Speichern wird erneut versucht.
   */
  const flush = useCallback(async (): Promise<boolean> => {
    while (pending.current) await pending.current;
    if (!dirty.current && !resyncRef.current) return true;
    dirty.current = false;
    if (resyncRef.current) {
      resyncRef.current = false;
      setState((st) => ({ ...st, resync: false }));
    }
    setSaving(true);
    const save = (async () => {
      const ack = await saveRef.current(itemsRef.current);
      setSaving(false);
      if (ack.ok) return true;
      if (ack.error === 'NOTES_LOCKED') setLock((l) => ({ ...l, server: true }));
      else {
        dirty.current = true;
        setState((st) => ({ ...st, resync: true }));
      }
      return false;
    })();
    pending.current = save;
    try {
      return await save;
    } finally {
      pending.current = null;
    }
  }, []);

  useEffect(() => {
    if (!dirty.current && !state.resync) return;
    const timer = setTimeout(() => {
      void flush();
    }, SAVE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [state.items, state.resync, flush]);

  const change = useCallback(
    (fn: (items: NoteItem[]) => NoteItem[], allowWhenLocked = false) => {
      if (locked && !allowWhenLocked) return;
      setState((s) => {
        const next = fn(s.items);
        if (next === s.items) return s;
        dirty.current = true;
        return { ...s, items: next, touched: true };
      });
    },
    [locked],
  );

  return {
    items,
    locked,
    saving,
    flush,
    add: (text: string) => {
      change((cur) => {
        const [t] = parseLines(text.replace(/[\r\n\t]+/gu, ' '), cur);
        return t && cur.length < NOTES_MAX ? [...cur, { id: uuid(), text: t, used: false }] : cur;
      });
    },
    addMany: (text: string) => {
      change((cur) => {
        const lines = parseLines(text, cur).slice(0, NOTES_MAX - cur.length);
        return lines.length ? [...cur, ...lines.map((t) => ({ id: uuid(), text: t, used: false }))] : cur;
      });
    },
    update: (id: string, text: string) => {
      change((cur) => {
        const t = text.trim().slice(0, NOTE_MAX_CHARS);
        return t ? cur.map((i) => (i.id === id ? { ...i, text: t } : i)) : cur;
      });
    },
    toggleUsed: (id: string) => {
      change((cur) => cur.map((i) => (i.id === id ? { ...i, used: !i.used } : i)), true);
    },
    remove: (id: string) => {
      change((cur) => cur.filter((i) => i.id !== id));
    },
    reorder: (from: number, to: number) => {
      change((cur) => {
        if (from === to || from < 0 || to < 0 || from >= cur.length || to >= cur.length) return cur;
        const next = [...cur];
        const [m] = next.splice(from, 1);
        if (m) next.splice(to, 0, m);
        return next;
      });
    },
  };
}
