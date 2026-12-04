import { MAX_TEAM_NOTE_ITEMS, type TeamNoteOp } from '@bidrix/shared';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../lib/errors.ts';
import { parseLines } from '../../lib/notes.ts';
import type { TeamNotesStore } from '../../lib/team-notes.ts';
import { uuid } from '../../lib/uuid.ts';
import { toast } from '../../ui/index.ts';
import { NotesList, type ListApi, type ListItem, type SubmitFromList } from './NotesList.tsx';

/** Zeichengrenze eines Teamlisten-Eintrags (Server: `TeamNoteOpSchema`). */
export const TEAM_NOTE_MAX_CHARS = 120;
/** Abstand zwischen zwei gesendeten Operationen: der Server erlaubt 10 je Sekunde. */
const OP_SPACING_MS = 120;
/** Wartezeit vor dem einen erneuten Versuch nach RATE_LIMITED (Fenster des Servers: 1 s). */
const RATE_RETRY_MS = 1000;

const sleep = (ms: number) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });

interface TeamNotesOptions {
  editable: boolean;
  /** Abhaken trotz Sperre (Server erlaubt es nach der Überlegungszeit). */
  canToggle: boolean;
}

/**
 * Teamliste als `ListApi`: jede Änderung ist eine Operation an den Server, sofort sichtbar (optimistisch). Operationen
 * gehen nacheinander raus (Reihenfolge bleibt, Ratenlimit wird eingehalten); eine Ablehnung rollt zurück und meldet sich.
 */
export function useTeamNotesApi(store: TeamNotesStore, { editable, canToggle }: TeamNotesOptions): ListApi {
  const { t } = useTranslation();
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const lastSent = useRef(0);

  const run = useCallback(
    (op: TeamNoteOp) => {
      // Team beim Auslösen festhalten: nach einem Teamwechsel verwirft der Store die Operation.
      const teamId = store.getSnapshot().teamId;
      chain.current = chain.current.then(async () => {
        const wait = lastSent.current + OP_SPACING_MS - Date.now();
        if (wait > 0) await sleep(wait);
        lastSent.current = Date.now();
        let ack = await store.apply(op, teamId);
        if (ack && !ack.ok && ack.error === 'RATE_LIMITED') {
          await sleep(RATE_RETRY_MS);
          lastSent.current = Date.now();
          ack = await store.apply(op, teamId);
        }
        if (ack && !ack.ok) toast(errorMessage(t, { code: ack.error }), 'danger');
      });
    },
    [store, t],
  );

  return useMemo(() => {
    const items = snap.items;
    const locked = !editable;
    const clean = (text: string) => text.trim().slice(0, TEAM_NOTE_MAX_CHARS).trim();
    return {
      items,
      locked,
      saving: snap.pending > 0,
      canToggle: editable || canToggle,
      add: (text) => {
        if (locked) return;
        const [line] = parseLines(text.replace(/[\r\n\t]+/gu, ' '), items);
        const v = line ? clean(line) : '';
        if (v && items.length < MAX_TEAM_NOTE_ITEMS) run({ kind: 'add', id: uuid(), text: v });
      },
      addMany: (text) => {
        if (locked) return;
        const lines = parseLines(text, items).slice(0, MAX_TEAM_NOTE_ITEMS - items.length);
        for (const line of lines) {
          const v = clean(line);
          if (v) run({ kind: 'add', id: uuid(), text: v });
        }
      },
      update: (id, text) => {
        const v = clean(text);
        const cur = items.find((i) => i.id === id);
        if (locked || !v || !cur || cur.text === v) return;
        run({ kind: 'edit', id, text: v });
      },
      toggleUsed: (id) => {
        if (editable || canToggle) run({ kind: 'toggleUsed', id });
      },
      remove: (id) => {
        if (!locked) run({ kind: 'remove', id });
      },
      reorder: (from, to) => {
        const item = items[from];
        if (locked || !item || from === to || to < 0 || to >= items.length) return;
        run({ kind: 'move', id: item.id, toIndex: to });
      },
    } satisfies ListApi;
  }, [snap, editable, canToggle, run]);
}

interface TeamNotesProps {
  api: ListApi;
  label: string;
  submit: SubmitFromList | null;
  /** Namen der Mitspieler für die Verfasserzeile. */
  names: ReadonlyMap<string, string>;
  meId: string;
}

/** Gemeinsame Liste des Teams; zeigt bei fremden Einträgen, wer sie geschrieben hat. */
export function TeamNotes({ api, label, submit, names, meId }: TeamNotesProps) {
  const authorOf = (item: ListItem) =>
    item.byPlayerId && item.byPlayerId !== meId ? (names.get(item.byPlayerId) ?? null) : null;
  return (
    <NotesList
      notes={api}
      kind="team"
      label={label}
      maxChars={TEAM_NOTE_MAX_CHARS}
      maxItems={MAX_TEAM_NOTE_ITEMS}
      submit={submit}
      authorOf={authorOf}
    />
  );
}
