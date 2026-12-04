import { useTranslation } from 'react-i18next';
import { useInstance } from '../../lib/queries.ts';
import { cx } from '../../ui/index.ts';
import { LicenseDialog } from './AboutDialog.tsx';
import { attributionOf, shortUrl } from './attribution.ts';

const link =
  'rounded-sm underline decoration-line-strong underline-offset-2 transition-colors duration-(--lx-dur-fast) hover:text-ink hover:decoration-current';

/**
 * Dezente Zuordnung am Seitenende: Rechteinhaber, Lizenz (öffnet den mitgelieferten Text), Quellcode nur mit
 * konfigurierter `REPOSITORY_URL`, Version.
 */
export function AttributionFooter({ className }: { className?: string }) {
  const { t } = useTranslation();
  const d = useInstance().data;
  const a = attributionOf(d);
  return (
    <footer
      className={cx(
        'flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line px-4 py-4 text-xs text-muted sm:px-6',
        className,
      )}
    >
      <span>{t('about.copyright', { year: a.year, name: a.holder })}</span>
      <span aria-hidden>·</span>
      <LicenseDialog
        trigger={
          <button type="button" className={link}>
            {t('about.licenseValue')}
          </button>
        }
      />
      {a.repositoryUrl ? (
        <>
          <span aria-hidden>·</span>
          <a href={a.repositoryUrl} rel="noreferrer noopener" target="_blank" className={link}>
            {t('about.sourceShort')}
            <span className="sr-only">
              {' '}
              ({shortUrl(a.repositoryUrl)}, {t('about.newTab')})
            </span>
          </a>
        </>
      ) : null}
      {d ? <span className="lx-num ml-auto font-mono">v{d.version}</span> : null}
    </footer>
  );
}
