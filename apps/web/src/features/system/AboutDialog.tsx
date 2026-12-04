import { ChevronDown, ExternalLink, Info } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useInstance } from '../../lib/queries.ts';
import { cx, Dialog, IconButton, Logo, Skeleton } from '../../ui/index.ts';
import { attributionOf, LICENSE_TEXT, shortUrl } from './attribution.ts';

/** Absätze der Lizenz; die festen Zeilenumbrüche der Datei werden für die Anzeige zu Fließtext. */
const LICENSE_PARAGRAPHS = LICENSE_TEXT.trim()
  .split(/\r?\n\s*\r?\n/u)
  .map((p) => p.replace(/\s*\r?\n\s*/gu, ' '));

/** Lizenztext (wörtlich, nur umbrochen) als scrollbarer, per Tastatur erreichbarer Block. */
export function LicenseText({ id }: { id?: string }) {
  const { t } = useTranslation();
  return (
    <div
      id={id}
      role="region"
      tabIndex={0}
      aria-label={t('about.licenseText')}
      className="grid max-h-72 gap-3 overflow-auto rounded-sm border border-line bg-surface-2 p-4 text-[0.8125rem] leading-relaxed text-ink"
    >
      {LICENSE_PARAGRAPHS.map((p, i) => (
        <p key={i} className={i === 0 ? 'font-semibold' : undefined}>
          {p}
        </p>
      ))}
    </div>
  );
}

/** Eigener Dialog mit dem Lizenztext – für die Fußzeile. */
export function LicenseDialog({ trigger }: { trigger: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Dialog trigger={trigger} title={t('about.licenseTitle')} closeLabel={t('common.close')} wide>
      <LicenseText />
    </Dialog>
  );
}

export function ExternalLinkText({ href, children }: { href: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <a
      href={href}
      rel="noreferrer noopener"
      target="_blank"
      className="inline-flex items-center gap-1 break-all text-accent-ink underline underline-offset-2"
    >
      {children}
      <ExternalLink aria-hidden strokeWidth={1.5} className="size-3.5 shrink-0" />
      <span className="sr-only">{t('about.newTab')}</span>
    </a>
  );
}

export function AboutDialog() {
  const { t } = useTranslation();
  const instance = useInstance();
  const d = instance.data;
  const a = attributionOf(d);
  const [showLicense, setShowLicense] = useState(false);
  const licenseId = useId();
  const rows: [string, ReactNode][] = d
    ? [
        [t('about.version'), <span className="lx-num font-mono">{d.version}</span>],
        [
          t('about.author'),
          a.authorUrl ? <ExternalLinkText href={a.authorUrl}>{a.author}</ExternalLinkText> : a.author,
        ],
        [
          t('about.license'),
          <button
            type="button"
            aria-expanded={showLicense}
            aria-controls={licenseId}
            onClick={() => {
              setShowLicense((v) => !v);
            }}
            className="inline-flex items-center gap-1 rounded-sm font-medium text-accent-ink underline underline-offset-2"
          >
            {t('about.licenseValue')}
            <ChevronDown
              aria-hidden
              strokeWidth={1.5}
              className={cx(
                'size-3.5 transition-transform duration-(--lx-dur-fast)',
                showLicense && 'rotate-180',
              )}
            />
          </button>,
        ],
        ...(a.repositoryUrl
          ? [
              [
                t('about.repository'),
                <ExternalLinkText href={a.repositoryUrl}>{shortUrl(a.repositoryUrl)}</ExternalLinkText>,
              ] as [string, ReactNode],
            ]
          : []),
      ]
    : [];
  return (
    <Dialog
      trigger={<IconButton label={t('nav.about')} icon={<Info strokeWidth={1.5} />} size="sm" />}
      title={t('about.title')}
      closeLabel={t('common.close')}
    >
      <Logo className="h-8 justify-self-start" alt="" />
      <p className="text-sm text-muted">{t('about.body')}</p>
      {d ? (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="min-w-0 text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {showLicense ? <LicenseText id={licenseId} /> : null}
          <div className="grid gap-1 border-t border-line pt-4 text-xs text-muted">
            <p data-testid="about-copyright">
              {t('about.copyright', { year: a.year, name: a.holder })} · {t('about.licenseValue')}
            </p>
            <p>{t('about.basedOn')}</p>
          </div>
        </>
      ) : (
        <Skeleton className="h-24" />
      )}
    </Dialog>
  );
}
