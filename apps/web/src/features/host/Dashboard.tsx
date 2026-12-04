import { useQuery } from '@tanstack/react-query';
import { DoorOpen, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../../lib/api.ts';
import { Badge, Button, buttonClass, EmptyState, Skeleton, type BadgeTone } from '../../ui/index.ts';
import { CreateRoomDialog } from './CreateRoomDialog.tsx';

interface RoomRow {
  id: string;
  code: string;
  name: string;
  status: 'open' | 'playing' | 'finished' | 'closed';
  createdAt: string;
  participants: number;
}

const TONE: Record<RoomRow['status'], BadgeTone> = {
  open: 'accent',
  playing: 'success',
  finished: 'neutral',
  closed: 'neutral',
};

export function Dashboard() {
  const { t, i18n } = useTranslation();
  const rooms = useQuery({
    queryKey: ['rooms'],
    queryFn: async () => (await api.get<{ rooms: RoomRow[] }>('/api/rooms')).rooms,
  });
  const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const createBtn = (
    <Button variant="primary" icon={<Plus strokeWidth={1.5} />}>
      {t('dashboard.create')}
    </Button>
  );
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-2xl font-bold tracking-tight">{t('dashboard.rooms')}</h1>
        <CreateRoomDialog trigger={createBtn} />
      </div>
      {rooms.isPending ? (
        <Skeleton className="h-40" />
      ) : rooms.data && rooms.data.length > 0 ? (
        <div className="relative overflow-x-auto rounded-md border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  {t('dashboard.colName')}
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  {t('dashboard.colCode')}
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  {t('dashboard.colStatus')}
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  {t('dashboard.colPlayers')}
                </th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                  {t('dashboard.colCreated')}
                </th>
                <th scope="col" className="px-4 py-2.5">
                  <span className="sr-only">{t('dashboard.open')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rooms.data.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-surface-2/60">
                  <td className="px-4 py-3 font-medium">{r.name}</td>
                  <td className="px-4 py-3 font-mono tracking-wider">{r.code}</td>
                  <td className="px-4 py-3">
                    <Badge tone={TONE[r.status]}>{t(`dashboard.status.${r.status}`)}</Badge>
                  </td>
                  <td className="lx-num px-4 py-3 text-right">{r.participants}</td>
                  <td className="hidden px-4 py-3 text-muted md:table-cell">
                    {fmt.format(new Date(r.createdAt))}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/app/rooms/${r.id}`}
                      className={buttonClass('secondary', 'sm')}
                      aria-label={`${t('dashboard.open')}: ${r.name}`}
                    >
                      {t('dashboard.open')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={<DoorOpen strokeWidth={1.5} />}
          title={t('dashboard.empty')}
          body={t('dashboard.emptyBody')}
          action={<CreateRoomDialog trigger={createBtn} />}
        />
      )}
    </div>
  );
}
