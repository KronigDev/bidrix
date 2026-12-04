import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DoorClosed, DoorOpen, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import {
  Badge,
  ConfirmDialog,
  cx,
  EmptyState,
  IconButton,
  Skeleton,
  toast,
  type BadgeTone,
} from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatDateTime } from '../settings/format.ts';
import { row, td, th } from '../settings/Section.tsx';

export interface AdminRoom {
  id: string;
  code: string;
  name: string;
  status: 'open' | 'playing' | 'finished' | 'closed';
  locked: boolean;
  createdAt: string;
  host: string;
  participants: number;
  phase: string | null;
}

const KEY = ['admin', 'rooms'] as const;
const STATUS_TONE: Record<AdminRoom['status'], BadgeTone> = {
  open: 'accent',
  playing: 'success',
  finished: 'neutral',
  closed: 'neutral',
};

export function Rooms() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const rooms = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<{ rooms: AdminRoom[] }>('/api/admin/rooms')).rooms,
    refetchInterval: 15_000,
  });
  const close = async (r: AdminRoom) => {
    try {
      await api.post(`/api/admin/rooms/${encodeURIComponent(r.id)}/close`);
      toast(t('admin.rooms.closed'), 'success');
    } catch (e) {
      toast(errorMessage(t, e), 'danger');
    } finally {
      await client.invalidateQueries({ queryKey: KEY });
    }
  };

  if (rooms.isPending) return <Skeleton className="h-40 w-full" />;
  if (rooms.isError) return <FormAlert>{t('admin.loadError')}</FormAlert>;
  if (rooms.data.length === 0) {
    return (
      <EmptyState
        icon={<DoorOpen strokeWidth={1.5} />}
        title={t('admin.rooms.empty')}
        body={t('admin.rooms.emptyBody')}
      />
    );
  }
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[52rem] text-sm">
        <thead>
          <tr>
            <th className={th}>{t('admin.rooms.colCode')}</th>
            <th className={th}>{t('admin.rooms.colName')}</th>
            <th className={th}>{t('admin.rooms.colHost')}</th>
            <th className={th}>{t('admin.rooms.colStatus')}</th>
            <th className={th}>{t('admin.rooms.colPhase')}</th>
            <th className={cx(th, 'text-right')}>{t('admin.rooms.colPlayers')}</th>
            <th className={th}>{t('admin.rooms.colCreated')}</th>
            <th className={th}>
              <span className="sr-only">{t('common.more')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rooms.data.map((r) => (
            <tr key={r.id} className={row}>
              <td className={cx(td, 'font-mono text-[0.8125rem] tracking-wider text-ink')}>{r.code}</td>
              <td className={cx(td, 'font-medium text-ink')}>{r.name}</td>
              <td className={cx(td, 'text-muted')}>{r.host}</td>
              <td className={td}>
                <span className="flex flex-wrap gap-1">
                  <Badge tone={STATUS_TONE[r.status]}>
                    {t(`admin.rooms.status.${r.status}`, { defaultValue: r.status })}
                  </Badge>
                  {r.locked ? (
                    <Badge icon={<Lock aria-hidden strokeWidth={1.5} />}>{t('admin.rooms.locked')}</Badge>
                  ) : null}
                </span>
              </td>
              <td className={cx(td, 'text-muted')}>
                {r.phase
                  ? t(`admin.rooms.phase.${r.phase}`, { defaultValue: r.phase })
                  : t('admin.rooms.noPhase')}
              </td>
              <td className={cx(td, 'lx-num text-right text-ink')}>{r.participants}</td>
              <td className={cx(td, 'lx-num whitespace-nowrap text-muted')}>
                {formatDateTime(r.createdAt, i18n.language)}
              </td>
              <td className={cx(td, 'w-10 text-right')}>
                <ConfirmDialog
                  trigger={
                    <IconButton
                      size="sm"
                      tone="danger"
                      label={t('admin.rooms.close', { name: r.name })}
                      icon={<DoorClosed strokeWidth={1.5} />}
                    />
                  }
                  title={t('admin.rooms.closeTitle', { name: r.name })}
                  body={t('admin.rooms.closeBody')}
                  confirmLabel={t('admin.rooms.closeConfirm')}
                  cancelLabel={t('common.cancel')}
                  tone="danger"
                  onConfirm={() => close(r)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
