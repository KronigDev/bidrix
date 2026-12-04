import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button } from '../../ui/index.ts';
import { NotFound } from './NotFound.tsx';

export function ErrorPage() {
  const { t } = useTranslation();
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  return (
    <section role="alert" className="mx-auto grid max-w-lg gap-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold">{t('errorPage.title')}</h1>
      <p className="text-muted">{t('errorPage.body')}</p>
      <div>
        <Button
          variant="primary"
          onClick={() => {
            window.location.reload();
          }}
        >
          {t('errorPage.reload')}
        </Button>
      </div>
    </section>
  );
}
