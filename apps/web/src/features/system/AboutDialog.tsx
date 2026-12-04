import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useInstance } from '../../lib/queries.ts';
import { Dialog, IconButton, Logo, Skeleton } from '../../ui/index.ts';

export function AboutDialog() {
  const { t } = useTranslation();
  const instance = useInstance();
  const d = instance.data;
  const rows: [string, React.ReactNode][] = d
    ? [
        [t('about.version'), <span className="lx-num font-mono">{d.version}</span>],
        [
          t('about.author'),
          d.authorUrl ? (
            <a
              href={d.authorUrl}
              rel="noreferrer noopener"
              target="_blank"
              className="text-accent-ink underline"
            >
              {d.authorName}
            </a>
          ) : (
            d.authorName
          ),
        ],
        [
          t('about.repository'),
          d.repositoryUrl ? (
            <a
              href={d.repositoryUrl}
              rel="noreferrer noopener"
              target="_blank"
              className="break-all text-accent-ink underline"
            >
              {d.repositoryUrl.replace(/^https?:\/\//u, '')}
            </a>
          ) : (
            '—'
          ),
        ],
        [t('about.license'), t('about.licenseValue')],
      ]
    : [];
  return (
    <Dialog
      trigger={<IconButton label={t('nav.about')} icon={<Info strokeWidth={1.5} />} size="sm" />}
      title={t('about.title')}
      closeLabel={t('common.close')}
    >
      <Logo className="h-8" alt="" />
      <p className="text-sm text-muted">{t('about.body')}</p>
      {d ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Skeleton className="h-24" />
      )}
    </Dialog>
  );
}
