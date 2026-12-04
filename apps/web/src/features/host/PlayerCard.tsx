import type { PlayerState, SideState } from '@bidrix/game-engine';
import { Check, MoreHorizontal, Pencil, UserX, Wifi, WifiOff } from 'lucide-react';
import { useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  cx,
  Dialog,
  Field,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from '../../ui/index.ts';

export interface PlayerActions {
  onRename: (playerId: string, name: string) => void;
  onRemove: (playerId: string) => Promise<unknown>;
  /** Nur im Teammodus: Zuordnung ändern (`null` = ohne Team). */
  onMove?: (playerId: string, teamId: string | null) => void;
}

const NO_TEAM = '__none__';

/** Verbindungs- bzw. Gaststatus; nie nur über Farbe (Symbol + Text). */
function PlayerStatus({ player, online }: { player: PlayerState; online: boolean }) {
  const { t } = useTranslation();
  if (player.hostManaged)
    return (
      <Badge className="h-5 px-2" tone="neutral">
        <span title={t('lobby.guestHint')}>{t('lobby.guest')}</span>
      </Badge>
    );
  return (
    <span
      className={cx('inline-flex items-center gap-1 text-xs', online ? 'text-success' : 'text-warning')}
      title={online ? t('lobby.online') : t('lobby.offline')}
    >
      {online ? (
        <Wifi aria-hidden className="size-3.5" strokeWidth={1.5} />
      ) : (
        <WifiOff aria-hidden className="size-3.5" strokeWidth={1.5} />
      )}
      <span className="sr-only">{online ? t('lobby.online') : t('lobby.offline')}</span>
      {player.ready ? (
        <>
          <Check aria-hidden className="size-3.5 text-success" strokeWidth={2} />
          <span className="sr-only">{t('lobby.ready')}</span>
        </>
      ) : null}
    </span>
  );
}

function RenameDialog({
  player,
  open,
  onOpenChange,
  onRename,
}: {
  player: PlayerState;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onRename: PlayerActions['onRename'];
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(player.name);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (o) setName(player.name);
      }}
      title={t('lobby.renameTitle')}
      closeLabel={t('common.close')}
    >
      <form
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onRename(player.id, name.trim());
          onOpenChange(false);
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

/** Menü am Spieler: Teamzuordnung (Teammodus), Umbenennen, Entfernen. Vollständig per Tastatur bedienbar. */
export function PlayerMenu({
  player,
  teams,
  fullTeams,
  actions,
}: {
  player: PlayerState;
  teams: SideState[] | null;
  /** Teams mit voller Mitgliederzahl: im Menü gesperrt (mit Begründung). */
  fullTeams?: ReadonlySet<string>;
  actions: PlayerActions;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Nach „Zu Team verschieben“ zieht die Karte um; den Fokus setzt die Teamtafel auf den neuen Menüknopf.
  const moved = useRef(false);
  const { onMove } = actions;
  const stop = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
  };
  return (
    <>
      <Menu
        onCloseAutoFocus={(e) => {
          if (!moved.current) return;
          moved.current = false;
          e.preventDefault();
        }}
        trigger={
          <IconButton
            label={t('lobby.actionsFor', { name: player.name })}
            icon={<MoreHorizontal strokeWidth={1.5} />}
            size="sm"
            data-player-menu={player.id}
            // Ziehen (Maus, Touch, langes Drücken) startet nicht am Menüknopf.
            onPointerDown={stop}
            onMouseDown={stop}
            onTouchStart={stop}
          />
        }
      >
        {teams && onMove ? (
          <>
            <MenuLabel>{t('lobby.moveTo')}</MenuLabel>
            <MenuRadioGroup
              value={player.sideId ?? NO_TEAM}
              onValueChange={(v) => {
                const next = v === NO_TEAM ? null : v;
                if (next === player.sideId) return;
                moved.current = true;
                onMove(player.id, next);
              }}
            >
              {teams.map((team) => (
                <MenuRadioItem
                  key={team.id}
                  value={team.id}
                  disabled={team.id !== player.sideId && fullTeams?.has(team.id)}
                  hint={
                    team.id !== player.sideId && fullTeams?.has(team.id) ? t('lobby.teamFull') : undefined
                  }
                >
                  <span
                    aria-hidden
                    data-team={team.color}
                    className="size-2.5 shrink-0 rounded-full bg-team ring-1 ring-team-ink/40"
                  />
                  <span className="truncate">{team.name}</span>
                </MenuRadioItem>
              ))}
              <MenuRadioItem value={NO_TEAM}>
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full border border-dashed border-state"
                />
                {t('lobby.noTeam')}
              </MenuRadioItem>
            </MenuRadioGroup>
            <MenuSeparator />
          </>
        ) : null}
        <MenuItem
          icon={<Pencil aria-hidden strokeWidth={1.5} />}
          onSelect={() => {
            setRenaming(true);
          }}
        >
          {t('lobby.rename')}
        </MenuItem>
        <MenuItem
          icon={<UserX aria-hidden strokeWidth={1.5} />}
          tone="danger"
          onSelect={() => {
            setRemoving(true);
          }}
        >
          {t('lobby.removeItem')}
        </MenuItem>
      </Menu>
      <RenameDialog player={player} open={renaming} onOpenChange={setRenaming} onRename={actions.onRename} />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t('lobby.removeTitle', { name: player.name })}
        body={t('lobby.removeBody')}
        confirmLabel={t('lobby.remove')}
        cancelLabel={t('common.cancel')}
        tone="danger"
        onConfirm={() => actions.onRemove(player.id)}
      />
    </>
  );
}

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  player: PlayerState;
  online: boolean;
  /** Menü rechts; fehlt in der Zieh-Vorschau. */
  menu?: ReactNode;
  lifted?: boolean;
  ghost?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** Spieler-Schild: Avatar, Name, Status, Menü. */
export function PlayerCard({ player, online, menu, lifted, ghost, className, ref, ...rest }: CardProps) {
  return (
    <div
      ref={ref}
      className={cx(
        'lx-plate flex min-h-11 min-w-0 items-center gap-2.5 py-1.5 pl-2 pr-1',
        lifted && 'cursor-grabbing border-line-strong shadow-pop',
        ghost && 'opacity-40',
        className,
      )}
      {...rest}
    >
      <Avatar seed={player.avatarSeed} name={player.name} size={28} />
      <span className="min-w-0 flex-1 truncate text-sm font-medium" title={player.name}>
        {player.name}
      </span>
      <PlayerStatus player={player} online={online} />
      {menu ?? <span className="size-8" aria-hidden />}
    </div>
  );
}
