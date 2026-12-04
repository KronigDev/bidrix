import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { Button, cx, Skeleton } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatBytes, formatDateTime, formatNumber } from '../settings/format.ts';
import { row, td, th } from '../settings/Section.tsx';

export interface SystemInfo {
  dbSizeBytes: number;
  tableCounts: Record<string, number>;
  activeRooms: number;
  connectedSockets: number;
  uptimeSeconds: number;
  version: string;
  heartbeatAt: string | null;
}

export function formatUptime(t: TFunction, seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return t('admin.system.duration.d', { d, h });
  if (h > 0) return t('admin.system.duration.h', { h, m });
  return t('admin.system.duration.m', { m });
}

/** Kennzahlen als Anzeigetafel: große tabellarische Ziffern, darunter die Tabellenzählung. */
export function System() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const system = useQuery({
    queryKey: ['admin', 'system'],
    queryFn: () => api.get<SystemInfo>('/api/admin/system'),
    refetchInterval: 15_000,
  });
  if (system.isPending) return <Skeleton className="h-48 w-full" />;
  if (system.isError) return <FormAlert>{t('admin.loadError')}</FormAlert>;
  const s = system.data;
  const figures: { label: string; value: string }[] = [
    { label: t('admin.system.sockets'), value: formatNumber(s.connectedSockets, lang) },
    { label: t('admin.system.activeRooms'), value: formatNumber(s.activeRooms, lang) },
    { label: t('admin.system.dbSize'), value: formatBytes(s.dbSizeBytes, lang) },
    { label: t('admin.system.uptime'), value: formatUptime(t, s.uptimeSeconds) },
  ];
  return (
    <div className="grid gap-8">
      <dl className="grid grid-cols-2 border-y border-line lg:grid-cols-4">
        {figures.map((f, i) => (
          <div
            key={f.label}
            className={cx(
              'grid content-start gap-1 px-4 py-5 first:pl-0',
              i > 0 && 'border-l border-line',
              i === 2 && 'max-lg:border-l-0 max-lg:border-t max-lg:pl-0',
              i === 3 && 'max-lg:border-t',
            )}
          >
            <dt className="text-xs font-medium text-muted">{f.label}</dt>
            <dd className="lx-num font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-8 lg:grid-cols-[18rem_1fr] lg:gap-10">
        <dl className="grid content-start gap-3 text-sm">
          <div className="grid gap-0.5">
            <dt className="text-xs font-medium text-muted">{t('admin.system.version')}</dt>
            <dd className="font-mono text-ink">{s.version}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs font-medium text-muted">{t('admin.system.heartbeat')}</dt>
            <dd className="lx-num text-ink">
              {s.heartbeatAt ? formatDateTime(s.heartbeatAt, lang) : t('admin.system.heartbeatNever')}
            </dd>
          </div>
          <div className="pt-2">
            <Button
              size="sm"
              icon={<RefreshCw strokeWidth={1.5} />}
              busy={system.isFetching}
              onClick={() => void system.refetch()}
            >
              {t('admin.system.refresh')}
            </Button>
          </div>
        </dl>
        <div className="min-w-0">
          <h3 className="pb-2 text-sm font-semibold text-ink">{t('admin.system.tables')}</h3>
          <table className="w-full max-w-lg text-sm">
            <thead>
              <tr>
                <th className={th}>{t('admin.system.table')}</th>
                <th className={cx(th, 'text-right')}>{t('admin.system.rows')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.tableCounts).map(([name, n]) => (
                <tr key={name} className={row}>
                  <td className={cx(td, 'text-ink')}>
                    {t(`admin.system.tableName.${name}`, { defaultValue: name })}
                  </td>
                  <td className={cx(td, 'lx-num text-right text-muted')}>{formatNumber(n, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
