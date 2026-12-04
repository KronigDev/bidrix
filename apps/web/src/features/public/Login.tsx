import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { meQuery, useInstance, useMe } from '../../lib/queries.ts';
import { Button, Field, Input } from '../../ui/index.ts';
import { AuthPanel, FormAlert } from './AuthPanel.tsx';

/** Nur interne Pfade als Rücksprungziel – kein offener Redirect. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.startsWith('/\\') ? raw : '/app';
}

export function Login() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const me = useMe();
  const instance = useInstance().data;
  const client = useQueryClient();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: () => api.post('/api/auth/login', { username: username.trim(), password }),
    onSuccess: async () => {
      await client.query({ ...meQuery, staleTime: 0 });
      void navigate(next, { replace: true });
    },
  });

  if (instance?.setupRequired) return <Navigate to="/setup" replace />;
  if (me.data && !login.isPending && !login.isSuccess) return <Navigate to={next} replace />;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    login.mutate();
  };
  return (
    <AuthPanel
      title={t('login.title')}
      lead={t('login.lead')}
      aside={
        <Link to="/join" className="font-medium text-accent-ink underline">
          {t('login.joinInstead')}
        </Link>
      }
    >
      <form onSubmit={submit} className="grid gap-4">
        {login.error ? <FormAlert>{errorMessage(t, login.error)}</FormAlert> : null}
        <Field label={t('login.username')}>
          <Input
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
            }}
            autoComplete="username"
            autoFocus
            required
          />
        </Field>
        <Field label={t('login.password')}>
          <Input
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            autoComplete="current-password"
            required
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" busy={login.isPending}>
          {t('login.submit')}
        </Button>
      </form>
    </AuthPanel>
  );
}
