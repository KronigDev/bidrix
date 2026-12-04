import { Archive, CircleCheck, Globe, Lock, PencilLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../ui/index.ts';
import type { SetStatus, Visibility } from './data.ts';

/** Status mit Symbol und Text – nie nur über Farbe. */
export function StatusBadge({ status, version }: { status: SetStatus; version?: number | null }) {
  const { t } = useTranslation();
  if (status === 'published')
    return (
      <Badge tone="success" icon={<CircleCheck strokeWidth={1.5} aria-hidden />}>
        {t('sets.status.published')}
        {version ? <span className="lx-num font-mono">v{version}</span> : null}
      </Badge>
    );
  if (status === 'archived')
    return <Badge icon={<Archive strokeWidth={1.5} aria-hidden />}>{t('sets.status.archived')}</Badge>;
  return (
    <Badge tone="warning" icon={<PencilLine strokeWidth={1.5} aria-hidden />}>
      {t('sets.status.draft')}
    </Badge>
  );
}

export function VisibilityLabel({ visibility }: { visibility: Visibility }) {
  const { t } = useTranslation();
  const Icon = visibility === 'instance' ? Globe : Lock;
  return (
    <span className="inline-flex items-center gap-1.5 text-muted">
      <Icon aria-hidden strokeWidth={1.5} className="size-3.5" />
      {t(`sets.visibility.${visibility}`)}
    </span>
  );
}
