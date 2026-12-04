import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { HostView, PlayerState } from '@bidrix/game-engine';
import { ArrowDown, ArrowUp, Check, GripVertical, Pencil, UserX, Wifi, WifiOff } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, ConfirmDialog, cx, Dialog, Field, IconButton, Input } from '../../ui/index.ts';

interface Props {
  view: HostView;
  connected: string[];
  onReorder: (order: string[]) => void;
  onRename: (playerId: string, name: string) => void;
  onRemove: (playerId: string) => Promise<unknown>;
}

function RenameDialog({
  player,
  onRename,
}: {
  player: PlayerState;
  onRename: (id: string, name: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(player.name);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setName(player.name);
      }}
      trigger={<IconButton label={t('lobby.rename')} icon={<Pencil strokeWidth={1.5} />} size="sm" />}
      title={t('lobby.renameTitle')}
      closeLabel={t('common.close')}
    >
      <form
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onRename(player.id, name.trim());
          setOpen(false);
        }}
      >
        <Field label={t('lobby.newName')}>
          <Input
            value={name}
            maxLength={32}
            onChange={(e) => {
              setName(e.target.value);
            }}
            autoFocus
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="primary">
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Row({
  player,
  index,
  count,
  online,
  move,
  onRename,
  onRemove,
}: {
  player: PlayerState;
  index: number;
  count: number;
  online: boolean;
  move: (from: number, to: number) => void;
  onRename: Props['onRename'];
  onRemove: Props['onRemove'];
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: player.id,
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || !e.altKey) return;
    if (e.key === 'ArrowUp' && index > 0) {
      e.preventDefault();
      move(index, index - 1);
    } else if (e.key === 'ArrowDown' && index < count - 1) {
      e.preventDefault();
      move(index, index + 1);
    }
  };
  return (
    <li
      ref={setNodeRef}
      aria-label={player.name}
      tabIndex={0}
      onKeyDown={onKey}
      style={{
        transform: transform ? `translate3d(0, ${String(Math.round(transform.y))}px, 0)` : undefined,
        transition,
      }}
      className={cx(
        'lx-plate flex items-center gap-3 py-2 pl-1 pr-2',
        isDragging && 'relative z-10 shadow-pop',
      )}
    >
      <button
        type="button"
        className="grid h-9 w-6 cursor-grab touch-none place-items-center text-faint active:cursor-grabbing"
        {...attributes}
        {...listeners}
        aria-hidden
        tabIndex={-1}
      >
        <GripVertical className="size-4" strokeWidth={1.5} />
      </button>
      <span className="lx-num w-5 text-right font-mono text-xs text-faint">{index + 1}</span>
      <Avatar seed={player.avatarSeed} name={player.name} size={32} />
      <span className="min-w-0 flex-1 truncate font-medium">{player.name}</span>
      <span
        className={cx(
          'hidden items-center gap-1 text-xs sm:inline-flex',
          player.ready ? 'text-success' : 'text-faint',
        )}
      >
        {player.ready ? <Check aria-hidden className="size-3.5" strokeWidth={2} /> : null}
        {player.ready ? t('lobby.ready') : t('lobby.notReady')}
      </span>
      <span
        className={cx('inline-flex items-center gap-1 text-xs', online ? 'text-success' : 'text-warning')}
        title={online ? t('lobby.online') : t('lobby.offline')}
      >
        {online ? (
          <Wifi aria-hidden className="size-3.5" strokeWidth={1.5} />
        ) : (
          <WifiOff aria-hidden className="size-3.5" strokeWidth={1.5} />
        )}
        <span className="sr-only sm:not-sr-only">{online ? t('lobby.online') : t('lobby.offline')}</span>
      </span>
      <span className="flex items-center">
        <IconButton
          label={t('lobby.moveUp')}
          icon={<ArrowUp strokeWidth={1.5} />}
          size="sm"
          disabled={index === 0}
          onClick={() => {
            move(index, index - 1);
          }}
          className="hidden md:inline-grid"
        />
        <IconButton
          label={t('lobby.moveDown')}
          icon={<ArrowDown strokeWidth={1.5} />}
          size="sm"
          disabled={index === count - 1}
          onClick={() => {
            move(index, index + 1);
          }}
          className="hidden md:inline-grid"
        />
        <RenameDialog player={player} onRename={onRename} />
        <ConfirmDialog
          trigger={
            <IconButton
              label={t('lobby.remove')}
              icon={<UserX strokeWidth={1.5} />}
              size="sm"
              tone="danger"
            />
          }
          title={t('lobby.removeTitle', { name: player.name })}
          body={t('lobby.removeBody')}
          confirmLabel={t('lobby.remove')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          onConfirm={() => onRemove(player.id)}
        />
      </span>
    </li>
  );
}

export function PlayerList({ view, connected, onReorder, onRename, onRemove }: Props) {
  const players = view.players.filter((p) => !p.removed);
  const ids = players.map((p) => p.id);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const move = (from: number, to: number) => {
    onReorder(arrayMove(ids, from, to));
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    move(ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          {players.map((p, i) => (
            <Row
              key={p.id}
              player={p}
              index={i}
              count={players.length}
              online={connected.includes(p.id)}
              move={move}
              onRename={onRename}
              onRemove={onRemove}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}
