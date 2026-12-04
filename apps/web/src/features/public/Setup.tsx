import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { meQuery, useInstance } from '../../lib/queries.ts';
import { Button, Field, Input, Spinner } from '../../ui/index.ts';
import { AuthPanel, FormAlert } from './AuthPanel.tsx';

const USERNAME = /^[\p{L}\p{N}_.-]{3,40}$/u;

export function Setup() {
  const { t } = useTranslation();
  const instance = useInstance();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ token: '', username: '', password: '', repeat: '' });
  const [fieldErr, setFieldErr] = useState<Partial<Record<keyof typeof form, string>>>({});
  const setup = useMutation({
    mutationFn: () =>
      api.post('/api/setup', {
        token: form.token.trim(),
        username: form.username.trim(),
        password: form.password,
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['instance'] });
      await client.query({ ...meQuery, staleTime: 0 });
      void navigate('/app', { replace: true });
    },
  });

  if (instance.isPending) {
    return (
      <div className="grid min-h-[40dvh] place-items-center text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (instance.data && !instance.data.setupRequired && !setup.isSuccess)
    return <Navigate to="/login" replace />;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const errs: typeof fieldErr = {};
    if (!USERNAME.test(form.username.trim())) errs.username = t('setup.badUsername');
    if (form.password.length < 10) errs.password = t('setup.tooShort');
    else if (form.password !== form.repeat) errs.repeat = t('setup.mismatch');
    setFieldErr(errs);
    if (Object.keys(errs).length === 0) setup.mutate();
  };

  return (
    <AuthPanel title={t('setup.title')} lead={t('setup.lead')}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        {setup.error ? <FormAlert>{errorMessage(t, setup.error)}</FormAlert> : null}
        <Field label={t('setup.token')}>
          <Input
            value={form.token}
            onChange={set('token')}
            autoComplete="one-time-code"
            className="font-mono"
            required
          />
        </Field>
        <Field label={t('setup.username')} hint={t('setup.usernameHint')} error={fieldErr.username}>
          <Input value={form.username} onChange={set('username')} autoComplete="username" required />
        </Field>
        <Field label={t('setup.password')} hint={t('setup.passwordHint')} error={fieldErr.password}>
          <Input
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete="new-password"
            required
          />
        </Field>
        <Field label={t('setup.passwordRepeat')} error={fieldErr.repeat}>
          <Input
            type="password"
            value={form.repeat}
            onChange={set('repeat')}
            autoComplete="new-password"
            required
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" busy={setup.isPending}>
          {t('setup.submit')}
        </Button>
      </form>
    </AuthPanel>
  );
}
