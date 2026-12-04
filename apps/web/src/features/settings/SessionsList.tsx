import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Monitor } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Badge, IconButton, Skeleton, toast } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { describeAgent, formatDateTime } from './format.ts';
import { row, td, th } from './Section.tsx';

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  current: boolean;
}

export function SessionsList() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: async () => (await api.get<{ sessions: SessionInfo[] }>('/api/auth/sessions')).sessions,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/api/auth/sessions/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      toast(t('settings.sessions.revoked'), 'success');
      await client.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (e) => {
      toast(errorMessage(t, e), 'danger');
    },
  });

  if (sessions.isPending) return <Skeleton className="h-28 w-full" />;
  if (sessions.isError) return <FormAlert>{t('settings.sessions.loadError')}</FormAlert>;

  const name = (s: SessionInfo) => {
    const a = describeAgent(s.userAgent);
    return a ? t('settings.sessions.on', a) : t('settings.sessions.unknownDevice');
  };
  const list = [...sessions.data].sort(
    (a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt),
  );

  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr>
            <th className={th}>{t('settings.sessions.device')}</th>
            <th className={th}>{t('settings.sessions.created')}</th>
            <th className={th}>{t('settings.sessions.lastSeen')}</th>
            <th className={th}>
              <span className="sr-only">{t('common.more')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.id} className={row}>
              <td className={td}>
                <span className="inline-flex items-center gap-2 font-medium text-ink">
                  <Monitor aria-hidden strokeWidth={1.5} className="size-4 text-faint" />
                  {name(s)}
                  {s.current ? <Badge tone="accent">{t('settings.sessions.current')}</Badge> : null}
                </span>
              </td>
              <td className={`${td} lx-num text-muted`}>{formatDateTime(s.createdAt, i18n.language)}</td>
              <td className={`${td} lx-num text-muted`}>{formatDateTime(s.lastSeenAt, i18n.language)}</td>
              <td className={`${td} w-10 text-right`}>
                {s.current ? null : (
                  <IconButton
                    size="sm"
                    tone="danger"
                    label={t('settings.sessions.revoke', { name: name(s) })}
                    icon={<LogOut strokeWidth={1.5} />}
                    disabled={revoke.isPending}
                    onClick={() => {
                      revoke.mutate(s.id);
                    }}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
