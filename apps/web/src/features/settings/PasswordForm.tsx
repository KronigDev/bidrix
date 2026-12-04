import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { meQuery } from '../../lib/queries.ts';
import { Button, Field, Input, toast } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

interface Errors {
  current?: string;
  next?: string;
  repeat?: string;
}

/** Passwort ändern: aktuelles + neues + Wiederholung; der Server meldet danach andere Sitzungen ab. */
export function PasswordForm() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const change = useMutation({
    mutationFn: () => api.post('/api/auth/password', { current, next }),
    onSuccess: async () => {
      setCurrent('');
      setNext('');
      setRepeat('');
      toast(t('settings.password.changed'), 'success');
      await client.query({ ...meQuery, staleTime: 0 });
      await client.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'INVALID_CREDENTIALS') {
        setErrors({ current: t('settings.password.wrongCurrent') });
      }
    },
  });

  const validate = (): Errors => {
    const out: Errors = {};
    if (next.length < PASSWORD_MIN) out.next = t('settings.password.tooShort', { min: PASSWORD_MIN });
    else if (next.length > PASSWORD_MAX) out.next = t('settings.password.tooLong', { max: PASSWORD_MAX });
    else if (next === current) out.next = t('settings.password.same');
    if (!out.next && repeat !== next) out.repeat = t('settings.password.mismatch');
    return out;
  };

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length === 0) change.mutate();
  };

  const generalError =
    change.error && !(change.error instanceof ApiError && change.error.code === 'INVALID_CREDENTIALS')
      ? errorMessage(t, change.error)
      : null;

  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4">
      {generalError ? <FormAlert>{generalError}</FormAlert> : null}
      <Field label={t('settings.password.current')} error={errors.current}>
        <Input
          type="password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
          }}
          autoComplete="current-password"
          maxLength={PASSWORD_MAX}
          required
        />
      </Field>
      <Field
        label={t('settings.password.next')}
        hint={errors.next ? undefined : t('settings.password.hint', { min: PASSWORD_MIN, max: PASSWORD_MAX })}
        error={errors.next}
      >
        <Input
          type="password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value);
          }}
          autoComplete="new-password"
          required
        />
      </Field>
      <Field label={t('settings.password.repeat')} error={errors.repeat}>
        <Input
          type="password"
          value={repeat}
          onChange={(e) => {
            setRepeat(e.target.value);
          }}
          autoComplete="new-password"
          required
        />
      </Field>
      <div>
        <Button type="submit" variant="primary" busy={change.isPending}>
          {t('settings.password.submit')}
        </Button>
      </div>
    </form>
  );
}
