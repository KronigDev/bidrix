import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { buttonClass } from '../../ui/index.ts';

export function NotFound() {
  const { t } = useTranslation();
  return (
    <section className="mx-auto grid max-w-lg gap-4 px-6 py-24 text-center">
      <p className="lx-num font-display text-6xl font-bold text-accent-ink" aria-hidden>
        404
      </p>
      <h1 className="text-2xl font-semibold">{t('notFound.title')}</h1>
      <p className="text-muted">{t('notFound.body')}</p>
      <div>
        <Link to="/" className={buttonClass('primary', 'md')}>
          {t('notFound.home')}
        </Link>
      </div>
    </section>
  );
}
