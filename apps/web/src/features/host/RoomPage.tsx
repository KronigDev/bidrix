import type { HostView } from '@bidrix/game-engine';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { useSocketFactory } from '../../lib/socket-context.tsx';
import { useGameSocket } from '../../lib/socket.ts';
import { cx, Skeleton } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { ConnectionBar, ConnectionEnd } from '../system/Reconnect.tsx';
import type { RoomInfo } from './InvitePanel.tsx';
import { Lobby } from './Lobby.tsx';
import { useCommand } from '../../lib/useCommand.ts';
import { Control } from './Control.tsx';

function Room({ id }: { id: string }) {
  const { t } = useTranslation();
  const detail = useQuery({
    queryKey: ['room', id],
    queryFn: () => api.get<{ room: RoomInfo; game: HostView | null }>(`/api/rooms/${id}`),
  });
  const socket = useGameSocket<HostView>({ kind: 'host', roomId: id }, { connect: useSocketFactory() });
  const cmd = useCommand(socket.send, socket.view?.version);
  const view = socket.view ?? detail.data?.game ?? null;

  if (detail.error) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <FormAlert>{errorMessage(t, detail.error)}</FormAlert>
      </div>
    );
  }
  const ended = <ConnectionEnd status={socket.status} />;
  if (
    socket.status === 'closed' ||
    socket.status === 'denied' ||
    socket.status === 'kicked' ||
    socket.status === 'replaced'
  )
    return ended;
  const room = detail.data?.room;
  // Regiepult: eine kompakte Kopfzeile, damit das Pult in die Fensterhöhe passt.
  const desk = view !== null && view.phase !== 'lobby';
  return (
    <div>
      <ConnectionBar status={socket.status} />
      <div
        className={cx(
          'mx-auto flex flex-wrap items-center px-4 sm:px-6',
          desk ? 'max-w-[100rem] gap-x-4 gap-y-1 pt-3' : 'max-w-6xl gap-x-3 gap-y-1 pt-5',
        )}
      >
        <Link
          to="/app"
          className="inline-flex items-center gap-1 rounded-sm text-sm text-muted hover:text-ink"
        >
          <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
          {t('room.back')}
        </Link>
        <h1
          className={cx(
            'font-display font-bold tracking-tight',
            desk ? 'min-w-0 truncate text-lg' : 'w-full text-2xl',
          )}
        >
          {room?.name ?? t('room.loading')}
        </h1>
      </div>
      {!room || !view ? (
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          <Skeleton className="h-64" />
        </div>
      ) : view.phase === 'lobby' ? (
        <Lobby room={room} view={view} presence={socket.presence} cmd={cmd} />
      ) : (
        <Control room={room} view={view} socket={socket} cmd={cmd} />
      )}
    </div>
  );
}

export function RoomPage() {
  const { id = '' } = useParams();
  return <Room key={id} id={id} />;
}
