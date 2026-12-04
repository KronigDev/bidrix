import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../lib/queries.ts';
import { ApiTokens, CreateTokenButton } from './ApiTokens.tsx';
import { PasswordForm } from './PasswordForm.tsx';
import { PageHeader, Section } from './Section.tsx';
import { SessionsList } from './SessionsList.tsx';

export function Settings() {
  const { t } = useTranslation();
  const me = useMe().data;
  const [createOpen, setCreateOpen] = useState(false);
  const mustChange = me?.mustChangePassword === true;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6">
      <PageHeader title={t('settings.title')} lead={t('settings.lead')} />
      {mustChange ? (
        <p
          role="alert"
          className="mb-6 flex items-start gap-2.5 rounded-sm border border-warning/40 bg-warning-soft px-3 py-2.5 text-sm font-medium text-warning"
        >
          <ShieldAlert aria-hidden strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" />
          {t('settings.mustChange')}
        </p>
      ) : null}
      <Section title={t('settings.password.title')} body={t('settings.password.body')}>
        <PasswordForm />
      </Section>
      {mustChange ? null : (
        <>
          <Section title={t('settings.sessions.title')} body={t('settings.sessions.body')}>
            <SessionsList />
          </Section>
          <Section
            title={t('settings.tokens.title')}
            body={t('settings.tokens.body')}
            action={
              <CreateTokenButton
                onClick={() => {
                  setCreateOpen(true);
                }}
              />
            }
          >
            <ApiTokens createOpen={createOpen} onCreateOpenChange={setCreateOpen} />
          </Section>
        </>
      )}
    </div>
  );
}
