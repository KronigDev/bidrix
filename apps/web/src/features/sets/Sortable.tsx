import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { GripVertical } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';

/**
 * Sortierbare Liste (dnd-kit) mit Ziehgriff. Tastatur: Griff fokussieren, Leertaste aufnehmen, Pfeiltasten
 * verschieben, Leertaste ablegen, Escape abbrechen. Ansagen für Screenreader sind übersetzt.
 */

type RenderItem<T> = (item: T, index: number, handle: (label: string) => ReactNode) => ReactNode;

function Item<T extends { id: string }>({
  item,
  index,
  render,
  className,
}: {
  item: T;
  index: number;
  render: RenderItem<T>;
  className?: string;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });
  const handle = (label: string) => (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={label}
      title={label}
      className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-sm text-faint hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
    >
      <GripVertical aria-hidden strokeWidth={1.5} className="size-4" />
    </button>
  );
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(0, ${String(Math.round(transform.y))}px, 0)` : undefined,
        transition,
      }}
      className={cx(className, isDragging && 'relative z-10 shadow-pop')}
    >
      {render(item, index, handle)}
    </li>
  );
}

export function SortableList<T extends { id: string }>({
  items,
  onMove,
  render,
  className,
  itemClassName,
  label,
}: {
  items: T[];
  onMove: (from: number, to: number) => void;
  render: RenderItem<T>;
  className?: string;
  itemClassName?: string;
  label: string;
}) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const pos = (id: UniqueIdentifier) => items.findIndex((i) => i.id === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('setEditor.dnd.start', { pos: pos(active.id) }),
    onDragOver: ({ over }) => (over ? t('setEditor.dnd.over', { pos: pos(over.id) }) : undefined),
    onDragEnd: ({ over }) =>
      over ? t('setEditor.dnd.end', { pos: pos(over.id) }) : t('setEditor.dnd.cancel'),
    onDragCancel: () => t('setEditor.dnd.cancel'),
  };
  const end = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from >= 0 && to >= 0) onMove(from, to);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={end}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('setEditor.dnd.instructions') },
      }}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ol className={className} aria-label={label}>
          {items.map((item, index) => (
            <Item key={item.id} item={item} index={index} render={render} className={itemClassName} />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [it] = next.splice(from, 1);
  if (it !== undefined) next.splice(to, 0, it);
  return next;
}
