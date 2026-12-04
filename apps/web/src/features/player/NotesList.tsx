import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type SubmitEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { NoteItem } from '../../lib/notes.ts';
import { cx, IconButton, Input } from '../../ui/index.ts';

/** Eintrag einer Liste; Teamlisten nennen den Verfasser. */
export type ListItem = NoteItem & { byPlayerId?: string };

/**
 * Gemeinsame Schnittstelle der privaten Liste (`useNotes`) und der Teamliste (`useTeamNotesApi`).
 * `canToggle: false` sperrt auch das Abhaken (Teamliste außerhalb der erlaubten Phasen).
 */
export interface ListApi {
  items: ListItem[];
  locked: boolean;
  saving: boolean;
  canToggle?: boolean;
  add: (text: string) => void;
  addMany: (text: string) => void;
  update: (id: string, text: string) => void;
  toggleUsed: (id: string) => void;
  remove: (id: string) => void;
  reorder: (from: number, to: number) => void;
}

/** Einreichen aus der Liste (Beweisphase der eigenen Seite): ein Tippen reicht den Eintrag ein. */
export interface SubmitFromList {
  onSubmit: (item: ListItem) => void;
  isSubmitted: (item: ListItem) => boolean;
}

const SEARCH_FROM = 15;

interface NotesListProps {
  notes: ListApi;
  kind: 'private' | 'team';
  /** Zugänglicher Name der Liste („Meine Liste“, „Teamliste“). */
  label: string;
  maxChars: number;
  maxItems: number;
  submit?: SubmitFromList | null;
  /** Name des Verfassers (Teamliste); `null` = selbst oder unbekannt. */
  authorOf?: (item: ListItem) => string | null;
}

/** Fokus nach dem Umsortieren wiederherstellen: React verschiebt DOM-Knoten, dabei kann der Fokus verloren gehen. */
type FocusTarget = { id: string; role: string } | null;

export function NotesList({ notes, kind, label, maxChars, maxItems, submit, authorOf }: NotesListProps) {
  const { t } = useTranslation();
  const { items, locked, saving } = notes;
  const canToggle = notes.canToggle ?? true;
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const focusTarget = useRef<FocusTarget>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const q = query.trim().toLocaleLowerCase();
  const searching = items.length >= SEARCH_FROM && q !== '';
  const visible = searching ? items.filter((i) => i.text.toLocaleLowerCase().includes(q)) : items;
  const reorderable = !locked && !searching && items.length > 1;

  useLayoutEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-note-id="${target.id}"] [data-focus="${target.role}"]`)
      ?.focus();
  }, [items]);

  const move = (id: string, delta: number, role: string) => {
    const from = items.findIndex((i) => i.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= items.length) return;
    notes.reorder(from, to);
    focusTarget.current = { id, role };
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const textOf = (id: string | number) => items.find((i) => i.id === id)?.text ?? '';
  const posOf = (id: string | number | undefined) => items.findIndex((i) => i.id === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('player.notes.dnd.start', { text: textOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over ? t('player.notes.dnd.over', { text: textOf(active.id), pos: posOf(over.id) }) : undefined,
    onDragEnd: ({ active, over }) =>
      over ? t('player.notes.dnd.end', { text: textOf(active.id), pos: posOf(over.id) }) : undefined,
    onDragCancel: () => t('player.notes.dnd.cancel'),
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    notes.reorder(
      items.findIndex((i) => i.id === active.id),
      items.findIndex((i) => i.id === over.id),
    );
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <p className="text-faint">{t(`player.notes.${kind}.hint`)}</p>
        <p className="lx-num shrink-0 text-faint">
          {t('player.notes.count', { count: items.length })}
          {!locked && saving ? <span className="ml-2">{t('player.notes.saving')}</span> : null}
        </p>
      </div>

      {locked ? (
        <p className="flex items-start gap-2 text-sm text-muted">
          <Lock aria-hidden strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" />
          {canToggle || kind === 'private'
            ? t(`player.notes.${kind}.locked`)
            : t('player.notes.team.lockedFully')}
        </p>
      ) : null}

      {items.length >= SEARCH_FROM ? (
        <div className="relative">
          <Search
            aria-hidden
            strokeWidth={1.5}
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
          />
          <Input
            type="search"
            aria-label={t('player.notes.search')}
            placeholder={t('player.notes.search')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            className="h-11 scroll-mt-36 pl-9 text-base"
          />
        </div>
      ) : null}

      {items.length === 0 ? (
        <p className="rounded-sm border border-dashed border-line-strong px-4 py-5 text-sm text-muted">
          {t(locked ? `player.notes.${kind}.lockedEmpty` : `player.notes.${kind}.empty`)}
        </p>
      ) : visible.length === 0 ? (
        <p className="px-1 py-3 text-sm text-muted">{t('player.notes.noMatch')}</p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements,
            screenReaderInstructions: { draggable: t('player.notes.dnd.instructions') },
          }}
        >
          <SortableContext items={visible.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            <ul
              ref={listRef}
              aria-label={label}
              className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface"
            >
              {visible.map((item, idx) => (
                <NoteRow
                  key={item.id}
                  item={item}
                  first={idx === 0}
                  last={idx === visible.length - 1}
                  locked={locked}
                  reorderable={reorderable}
                  submit={submit ?? null}
                  canToggle={canToggle}
                  author={authorOf?.(item) ?? null}
                  maxChars={maxChars}
                  editing={editing === item.id}
                  onEdit={(on) => {
                    setEditing(on ? item.id : null);
                  }}
                  onMove={(delta, role) => {
                    move(item.id, delta, role);
                  }}
                  notes={notes}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {!locked ? <AddNote notes={notes} kind={kind} maxChars={maxChars} maxItems={maxItems} /> : null}
    </div>
  );
}

/** Eingabe für neue Einträge: Enter fügt hinzu, mehrzeiliges Einfügen legt mehrere an, Fokus bleibt im Feld. */
function AddNote({
  notes,
  kind,
  maxChars,
  maxItems,
}: {
  notes: ListApi;
  kind: 'private' | 'team';
  maxChars: number;
  maxItems: number;
}) {
  const { t } = useTranslation();
  const hintId = useId();
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const full = notes.items.length >= maxItems;
  const count = notes.items.length;
  const prevCount = useRef(count);

  // Neue Einträge erscheinen über dem Feld: Feld im Blick behalten, ohne zu animieren.
  useEffect(() => {
    if (count > prevCount.current && document.activeElement === inputRef.current) {
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- fehlt in jsdom
      inputRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
    prevCount.current = count;
  }, [count]);

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (text.trim()) notes.add(text);
    setText('');
    inputRef.current?.focus();
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!/[\r\n\t]/u.test(pasted)) return;
    e.preventDefault();
    notes.addMany(text + pasted);
    setText('');
  };

  return (
    <form onSubmit={submit} className="grid gap-1.5">
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          aria-label={t(`player.notes.${kind}.add`)}
          aria-describedby={hintId}
          placeholder={t(`player.notes.${kind}.addPlaceholder`)}
          value={text}
          maxLength={maxChars}
          disabled={full}
          enterKeyHint="enter"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onPaste={onPaste}
          className="h-12 scroll-mt-36 text-base"
        />
        <IconButton
          type="submit"
          label={t('player.notes.addButton')}
          icon={<Plus strokeWidth={1.5} />}
          disabled={full}
          onMouseDown={(e) => {
            e.preventDefault();
          }}
          className="size-12 border border-line bg-surface"
        />
      </div>
      <p id={hintId} className="text-xs text-faint">
        {full ? t('player.notes.full', { max: maxItems }) : t('player.notes.pasteHint')}
      </p>
    </form>
  );
}

interface NoteRowProps {
  item: ListItem;
  first: boolean;
  last: boolean;
  locked: boolean;
  reorderable: boolean;
  submit: SubmitFromList | null;
  canToggle: boolean;
  author: string | null;
  maxChars: number;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onMove: (delta: number, role: string) => void;
  notes: ListApi;
}

function NoteRow({
  item,
  first,
  last,
  locked,
  reorderable,
  submit,
  canToggle,
  author,
  maxChars,
  editing,
  onEdit,
  onMove,
  notes,
}: NoteRowProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id, disabled: !reorderable });
  const editable = !locked;
  const canUse = submit !== null;
  const submitted = submit?.isSubmitted(item) ?? false;

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    if (!reorderable || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    e.preventDefault();
    const role = e.target instanceof HTMLElement ? (e.target.dataset.focus ?? 'main') : 'main';
    onMove(e.key === 'ArrowUp' ? -1 : 1, role);
  };

  return (
    <li
      ref={setNodeRef}
      data-note-id={item.id}
      onKeyDown={onKeyDown}
      style={{
        transform: transform ? `translate3d(0, ${String(Math.round(transform.y))}px, 0)` : undefined,
        transition: transition ?? undefined,
      }}
      className={cx('group relative flex min-h-11 items-center bg-surface', isDragging && 'z-10 shadow-pop')}
    >
      {reorderable ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          data-focus="drag"
          aria-label={t('player.notes.drag', { text: item.text })}
          className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-faint hover:text-ink active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden strokeWidth={1.5} className="size-4" />
        </button>
      ) : (
        <span className="w-3 shrink-0" />
      )}

      <label
        className={cx(
          'grid size-11 shrink-0 place-items-center',
          canToggle ? 'cursor-pointer' : 'opacity-50',
        )}
      >
        <input
          type="checkbox"
          data-focus="used"
          checked={item.used}
          disabled={!canToggle}
          aria-label={t('player.notes.markUsed', { text: item.text })}
          onChange={() => {
            notes.toggleUsed(item.id);
          }}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cx(
            'grid size-5 place-items-center rounded-[4px] border transition-colors duration-150',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
            item.used ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface',
          )}
        >
          {item.used ? <Check strokeWidth={2} className="size-3.5" /> : null}
        </span>
      </label>

      {editing && editable ? (
        <EditField
          initial={item.text}
          maxChars={maxChars}
          onDone={(text) => {
            if (text !== null) notes.update(item.id, text);
            onEdit(false);
          }}
        />
      ) : canUse ? (
        <button
          type="button"
          data-focus="main"
          aria-label={t(submitted ? 'player.notes.submitted' : 'player.notes.submit', { text: item.text })}
          disabled={submitted}
          onClick={() => {
            submit.onSubmit(item);
          }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-1 py-2 text-left text-base enabled:hover:text-accent-ink disabled:cursor-default"
        >
          <NoteText item={item} author={author} />
          {submitted ? (
            <span className="lx-state-pending ml-auto shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium text-muted">
              {t('player.notes.submittedBadge')}
            </span>
          ) : item.used ? null : (
            // Durchgestrichene (schon verwendete) Einträge bleiben antippbar, werben aber nicht mehr dafür.
            <Send aria-hidden strokeWidth={1.75} className="ml-auto size-4 shrink-0 text-accent-ink" />
          )}
        </button>
      ) : editable ? (
        <button
          type="button"
          data-focus="main"
          aria-label={t('player.notes.edit', { text: item.text })}
          onClick={() => {
            onEdit(true);
          }}
          className="min-h-11 min-w-0 flex-1 cursor-text px-1 py-2 text-left text-base"
        >
          <NoteText item={item} author={author} />
        </button>
      ) : (
        <span className="min-w-0 flex-1 px-1 py-2 text-base">
          <NoteText item={item} author={author} />
        </span>
      )}

      {editable && !editing ? (
        <>
          {canUse ? (
            <IconButton
              data-focus="edit"
              label={t('player.notes.edit', { text: item.text })}
              icon={<Pencil strokeWidth={1.5} />}
              onClick={() => {
                onEdit(true);
              }}
              className="size-11"
            />
          ) : null}
          {reorderable ? (
            <span className="contents">
              <IconButton
                data-focus="up"
                label={t('player.notes.up', { text: item.text })}
                icon={<ArrowUp strokeWidth={1.5} />}
                disabled={first}
                onClick={() => {
                  onMove(-1, 'up');
                }}
                className="sr-only size-11 focus-visible:not-sr-only"
              />
              <IconButton
                data-focus="down"
                label={t('player.notes.down', { text: item.text })}
                icon={<ArrowDown strokeWidth={1.5} />}
                disabled={last}
                onClick={() => {
                  onMove(1, 'down');
                }}
                className="sr-only size-11 focus-visible:not-sr-only"
              />
            </span>
          ) : null}
          <IconButton
            data-focus="remove"
            tone="danger"
            label={t('player.notes.remove', { text: item.text })}
            icon={<Trash2 strokeWidth={1.5} />}
            onClick={() => {
              notes.remove(item.id);
            }}
            className="size-11"
          />
        </>
      ) : null}
    </li>
  );
}

function NoteText({ item, author }: { item: ListItem; author: string | null }) {
  const { t } = useTranslation();
  return (
    <span className="block min-w-0">
      <span className={cx('block break-words', item.used && 'text-muted line-through decoration-1')}>
        {item.text}
        {item.used ? <span className="sr-only"> ({t('player.notes.used')})</span> : null}
      </span>
      {author ? (
        <span className="block text-xs text-faint">{t('player.notes.by', { name: author })}</span>
      ) : null}
    </span>
  );
}

/** Inline-Bearbeitung: Enter übernimmt, Escape bricht ab, Verlassen des Feldes übernimmt. */
function EditField({
  initial,
  maxChars,
  onDone,
}: {
  initial: string;
  maxChars: number;
  onDone: (text: string | null) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <Input
      autoFocus
      data-focus="main"
      aria-label={t('player.notes.editField')}
      value={text}
      maxLength={maxChars}
      onChange={(e) => {
        setText(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(text);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(null);
        }
      }}
      onBlur={() => {
        finish(text);
      }}
      className="mr-1 h-10 min-w-0 flex-1 scroll-mt-36 text-base"
    />
  );
}
