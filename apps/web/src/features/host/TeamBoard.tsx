import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import type { PlayerState, SideState } from '@bidrix/game-engine';
import { MAX_TEAMS, TEAM_MEMBER_LIMIT } from '@bidrix/shared';
import { useMutation } from '@tanstack/react-query';
import { Pencil, Plus, Shuffle, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../lib/errors.ts';
import {
  Button,
  ConfirmDialog,
  cx,
  EASE,
  IconButton,
  TeamChip,
  toast,
  useMotionDuration,
} from '../../ui/index.ts';
import { autoFillTeams } from './autoFill.ts';
import { lobbyApi } from './lobbyApi.ts';
import { PlayerCard, PlayerMenu, type PlayerActions } from './PlayerCard.tsx';
import { nextTeamColor, TeamDialog } from './TeamDialog.tsx';
import { useTeamMoves } from './useTeamMoves.ts';

const NONE = 'none';
const dropId = (teamId: string | null) => `team:${teamId ?? NONE}`;

/** Keine Ansagen von dnd-kit: Ziehen ist ein Mausweg; Tastatur und Screenreader nutzen das Menü am Spieler. */
const SILENT = {
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
  screenReaderInstructions: { draggable: '' },
};

interface Props {
  roomId: string;
  /** Version des Spielzustands; vorläufige Zuordnungen gelten bis zur bestätigten Version. */
  version: number;
  teams: SideState[];
  players: PlayerState[];
  connected: string[];
  actions: Omit<PlayerActions, 'onMove'>;
}

function DraggablePlayer({
  player,
  online,
  teams,
  full,
  actions,
}: {
  player: PlayerState;
  online: boolean;
  teams: SideState[];
  full: ReadonlySet<string>;
  actions: PlayerActions;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: player.id });
  return (
    <li>
      <PlayerCard
        ref={setNodeRef}
        player={player}
        online={online}
        ghost={isDragging}
        className="cursor-grab touch-manipulation"
        menu={<PlayerMenu player={player} teams={teams} fullTeams={full} actions={actions} />}
        {...listeners}
      />
    </li>
  );
}

/** Ablagefläche: Teamspalte oder „Ohne Team“. Hervorhebung beim Überfahren mit Rand und Fläche, nicht nur Farbe. */
function Drop({
  teamId,
  dragging,
  full,
  className,
  children,
  ...rest
}: {
  teamId: string | null;
  dragging: boolean;
  full?: boolean;
  className?: string;
  children: ReactNode;
  'aria-labelledby': string;
  'data-team'?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId(teamId), disabled: full });
  return (
    <section
      ref={setNodeRef}
      {...rest}
      className={cx(
        'grid min-w-0 content-start gap-3 rounded-lg border p-3 transition-[border-color,background-color] duration-(--lx-dur-fast) ease-out',
        dragging && !full ? 'border-dashed border-state' : 'border-line',
        isOver && !full && 'border-solid border-ink bg-surface-2',
        className,
      )}
    >
      {children}
    </section>
  );
}

function Members({
  members,
  teams,
  full,
  connected,
  actions,
  empty,
}: {
  members: PlayerState[];
  teams: SideState[];
  full: ReadonlySet<string>;
  connected: string[];
  actions: PlayerActions;
  empty: ReactNode;
}) {
  if (members.length === 0) return empty;
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      {members.map((p) => (
        <DraggablePlayer
          key={p.id}
          player={p}
          online={connected.includes(p.id)}
          teams={teams}
          full={full}
          actions={actions}
        />
      ))}
    </ul>
  );
}

function TeamColumn({
  roomId,
  team,
  teams,
  fullTeams,
  members,
  connected,
  actions,
  dragging,
  onDeleted,
}: {
  roomId: string;
  team: SideState;
  teams: SideState[];
  fullTeams: ReadonlySet<string>;
  members: PlayerState[];
  connected: string[];
  actions: PlayerActions;
  dragging: boolean;
  /** Nach dem Löschen: die Tafel setzt den Fokus, sobald die Spalte verschwunden ist. */
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const remove = useMutation({
    mutationFn: () => lobbyApi.deleteTeam(roomId, team.id),
    onSuccess: onDeleted,
    onError: (e) => toast(errorMessage(t, e), 'danger'),
  });
  const headingId = `team-${team.id}`;
  const full = members.length >= TEAM_MEMBER_LIMIT;
  return (
    <Drop teamId={team.id} dragging={dragging} full={full} aria-labelledby={headingId} data-team={team.color}>
      <header className="flex min-w-0 items-center gap-2">
        <h3 id={headingId} tabIndex={-1} className="min-w-0 rounded-full">
          <TeamChip color={team.color} name={team.name} />
        </h3>
        <span className="lx-num min-w-0 flex-1 truncate text-xs text-muted">
          {full ? t('lobby.teamFull') : t('lobby.members', { count: members.length })}
        </span>
        <IconButton
          label={t('lobby.editTeam', { name: team.name })}
          icon={<Pencil strokeWidth={1.5} />}
          size="sm"
          onClick={() => {
            setEditing(true);
          }}
        />
        <ConfirmDialog
          trigger={
            <IconButton
              label={t('lobby.deleteTeam', { name: team.name })}
              icon={<Trash2 strokeWidth={1.5} />}
              size="sm"
              tone="danger"
            />
          }
          title={t('lobby.deleteTeamTitle', { name: team.name })}
          body={t('lobby.deleteTeamBody')}
          confirmLabel={t('lobby.delete')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          onConfirm={() => remove.mutateAsync()}
        />
      </header>
      <Members
        members={members}
        teams={teams}
        full={fullTeams}
        connected={connected}
        actions={actions}
        empty={
          <p className="lx-state-pending rounded-sm border px-3 py-3 text-[0.8125rem] text-muted">
            {dragging ? t('lobby.dropHere') : t('lobby.emptyTeam')}
          </p>
        }
      />
      <TeamDialog roomId={roomId} team={team} teams={teams} open={editing} onOpenChange={setEditing} />
    </Drop>
  );
}

/**
 * Teams der Lobby: Spalten je Team plus „Ohne Team“. Zuordnen per Ziehen (Maus/Touch) oder per Menü am Spieler
 * („Zu Team verschieben“, vollständig per Tastatur). Teams anlegen, umbenennen, umfärben, löschen; „Teams
 * automatisch auffüllen“ verteilt Spieler mit Gerät ohne Team gleichmäßig.
 */
export function TeamBoard({ roomId, version, teams, players, connected, actions }: Props) {
  const { t } = useTranslation();
  const moves = useTeamMoves(roomId, version);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const dropMs = useMotionDuration('base') * 1000;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
  );
  const ordered = [...teams].sort((a, b) => a.position - b.position);
  const view = players.map((p) => ({ ...p, sideId: moves.sideOf(p) }));
  const known = new Set(ordered.map((x) => x.id));
  const unassigned = view.filter((p) => p.sideId === null || !known.has(p.sideId));
  const fill = autoFillTeams(view, ordered);
  const full = new Set(
    ordered.filter((x) => view.filter((p) => p.sideId === x.id).length >= TEAM_MEMBER_LIMIT).map((x) => x.id),
  );
  const root = useRef<HTMLDivElement>(null);
  // Fokus nach Tastaturaktionen, deren Auslöser verschwindet: Verschieben (Karte zieht in eine andere Spalte) und
  // Team löschen (Spalte fällt weg, sobald der neue Zustand da ist). Läuft nach jedem Rendern, bis das Ziel steht.
  const focusAfter = useRef<{ player: string } | { team: string; index: number } | null>(null);
  useEffect(() => {
    const want = focusAfter.current;
    const el = root.current;
    if (!want || !el) return;
    if ('player' in want) {
      const button = el.querySelector<HTMLElement>(`[data-player-menu="${want.player}"]`);
      if (!button) return;
      focusAfter.current = null;
      button.focus();
      return;
    }
    if (ordered.some((x) => x.id === want.team)) return;
    focusAfter.current = null;
    const next = ordered[want.index] ?? ordered[want.index - 1];
    el.querySelector<HTMLElement>(next ? `#team-${next.id}` : '#unassigned-h')?.focus();
  });

  const move = (playerId: string, teamId: string | null) => {
    const p = players.find((x) => x.id === playerId);
    const team = ordered.find((x) => x.id === teamId);
    if (p) setAnnounce(t('lobby.moved', { name: p.name, team: team?.name ?? t('lobby.noTeam') }));
    void moves.move({ playerId, teamId });
  };
  const all: PlayerActions = {
    ...actions,
    // Aus dem Menü (Tastatur): Fokus folgt dem Spieler in die neue Spalte.
    onMove: (playerId, teamId) => {
      focusAfter.current = { player: playerId };
      move(playerId, teamId);
    },
  };

  const addTeam = useMutation({
    mutationFn: () =>
      lobbyApi.createTeam(roomId, {
        name: freeName(t, ordered),
        color: nextTeamColor(ordered),
      }),
    onError: (e) => toast(errorMessage(t, e), 'danger'),
  });
  const autoFill = useMutation({
    mutationFn: () => moves.moveAll(fill),
    onSuccess: ({ done, total, error }) => {
      if (error === null) toast(t('lobby.autoFillDone'), 'success');
      else toast(`${t('lobby.autoFillPartial', { done, total })} ${errorMessage(t, error)}`, 'danger');
    },
  });

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id));
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const over = e.over ? String(e.over.id) : null;
    if (!over?.startsWith('team:')) return;
    const target = over.slice(5) === NONE ? null : over.slice(5);
    const p = view.find((x) => x.id === e.active.id);
    if (p && p.sideId !== target) move(p.id, target);
  };
  const active = activeId ? view.find((p) => p.id === activeId) : undefined;
  const dragging = active !== undefined;

  return (
    <DndContext
      sensors={sensors}
      accessibility={SILENT}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
      }}
    >
      <div ref={root} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
        <Drop
          teamId={null}
          dragging={dragging}
          aria-labelledby="unassigned-h"
          className={cx(unassigned.length === 0 && !dragging && 'border-transparent bg-surface-2/60 py-2.5')}
        >
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 id="unassigned-h" tabIndex={-1} className="rounded-sm text-sm font-semibold">
              {t('lobby.unassigned')}{' '}
              <span className="lx-num ml-0.5 font-normal text-muted">{unassigned.length}</span>
            </h3>
            <p className="min-w-0 flex-1 text-[0.8125rem] text-muted">
              {unassigned.length === 0 ? t('lobby.unassignedEmpty') : t('lobby.unassignedHint')}
            </p>
            {fill.length > 0 ? (
              <Button
                size="sm"
                icon={<Shuffle strokeWidth={1.5} />}
                busy={autoFill.isPending}
                title={t('lobby.autoFillHint', { count: fill.length })}
                onClick={() => {
                  autoFill.mutate();
                }}
              >
                {t('lobby.autoFill')}
              </Button>
            ) : null}
          </header>
          {unassigned.length > 0 ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-1.5">
              {unassigned.map((p) => (
                <DraggablePlayer
                  key={p.id}
                  player={p}
                  online={connected.includes(p.id)}
                  teams={ordered}
                  full={full}
                  actions={all}
                />
              ))}
            </ul>
          ) : null}
        </Drop>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
          {ordered.map((team, index) => (
            <TeamColumn
              key={team.id}
              roomId={roomId}
              team={team}
              teams={ordered}
              fullTeams={full}
              onDeleted={() => {
                focusAfter.current = { team: team.id, index };
              }}
              members={view.filter((p) => p.sideId === team.id)}
              connected={connected}
              actions={all}
              dragging={dragging}
            />
          ))}
          {ordered.length < MAX_TEAMS ? (
            <button
              type="button"
              onClick={() => {
                addTeam.mutate();
              }}
              disabled={addTeam.isPending}
              className={cx(
                'lx-press lx-state-pending grid min-h-24 place-items-center gap-1 rounded-lg border px-3 py-4 text-sm font-semibold text-muted',
                'transition-[background-color,color,border-color,transform] duration-(--lx-dur-fast) ease-out hover:border-line-strong hover:bg-surface-2 hover:text-ink',
                'disabled:cursor-progress',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Plus aria-hidden className="size-4" strokeWidth={1.5} />
                {t('lobby.addTeam')}
              </span>
            </button>
          ) : (
            <p className="self-center text-[0.8125rem] text-muted">
              {t('lobby.teamLimit', { max: MAX_TEAMS })}
            </p>
          )}
        </div>
      </div>
      <DragOverlay
        dropAnimation={
          dropMs > 0 ? { duration: dropMs, easing: `cubic-bezier(${EASE.out.join(', ')})` } : null
        }
      >
        {active ? (
          <PlayerCard
            player={active}
            online={connected.includes(active.id)}
            lifted
            className="scale-[1.02]"
          />
        ) : null}
      </DragOverlay>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </DndContext>
  );
}

/** „Team 3“, „Team 4“ … – der erste freie Standardname. */
function freeName(t: TFunction, teams: SideState[]): string {
  const taken = new Set(teams.map((x) => x.name.toLowerCase()));
  for (let n = teams.length + 1; ; n++) {
    const name = t('lobby.teamDefault', { n });
    if (!taken.has(name.toLowerCase())) return name;
  }
}
