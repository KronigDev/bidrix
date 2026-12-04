import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Select,
  Skeleton,
  toast,
} from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatDate, formatDateTime } from './format.ts';
import { SecretField } from './SecretField.tsx';
import { row, td, th } from './Section.tsx';

/** Vom Server angebotene Scopes (`apps/server/src/api-v1/tokens.ts`). */
export const TOKEN_SCOPES = ['question-sets:read', 'question-sets:write'] as const;
type Scope = (typeof TOKEN_SCOPES)[number];
/** i18next nutzt ':' als Namespace-Trenner – daher eigene Schlüssel je Scope. */
const SCOPE_KEY: Record<string, string> = {
  'question-sets:read': 'setsRead',
  'question-sets:write': 'setsWrite',
};
const EXPIRY = { never: 0, d30: 30, d90: 90, d365: 365 } as const;
type Expiry = keyof typeof EXPIRY;
const DAY = 86_400_000;

export interface ApiTokenInfo {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export function ApiTokens({
  createOpen,
  onCreateOpenChange,
}: {
  createOpen: boolean;
  onCreateOpenChange: (v: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const tokens = useQuery({
    queryKey: ['api-tokens'],
    queryFn: async () => (await api.get<{ tokens: ApiTokenInfo[] }>('/api/auth/api-tokens')).tokens,
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.del(`/api/auth/api-tokens/${encodeURIComponent(id)}`),
    onSuccess: async () => {
      toast(t('settings.tokens.revoked'), 'success');
      await client.invalidateQueries({ queryKey: ['api-tokens'] });
    },
    onError: (e) => {
      toast(errorMessage(t, e), 'danger');
    },
  });

  // Bezugszeit ist der Abruf der Liste – rein im Render, aktualisiert mit jedem Neuladen.
  const now = tokens.dataUpdatedAt;
  const active = (tokens.data ?? []).filter((x) => !x.revokedAt);

  return (
    <>
      <CreateTokenDialog open={createOpen} onOpenChange={onCreateOpenChange} />
      {tokens.isPending ? (
        <Skeleton className="h-28 w-full" />
      ) : tokens.isError ? (
        <FormAlert>{t('settings.tokens.loadError')}</FormAlert>
      ) : active.length === 0 ? (
        <EmptyState
          icon={<KeyRound strokeWidth={1.5} />}
          title={t('settings.tokens.empty')}
          body={t('settings.tokens.emptyBody')}
        />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr>
                <th className={th}>{t('settings.tokens.colName')}</th>
                <th className={th}>{t('settings.tokens.colScopes')}</th>
                <th className={th}>{t('settings.tokens.colCreated')}</th>
                <th className={th}>{t('settings.tokens.colLastUsed')}</th>
                <th className={th}>{t('settings.tokens.colExpires')}</th>
                <th className={th}>
                  <span className="sr-only">{t('common.more')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {active.map((tk) => {
                const expired = tk.expiresAt !== null && Date.parse(tk.expiresAt) <= now;
                return (
                  <tr key={tk.id} className={row}>
                    <td className={`${td} font-medium text-ink`}>{tk.name}</td>
                    <td className={td}>
                      <span className="flex flex-wrap gap-1">
                        {tk.scopes.map((s) => (
                          <Badge key={s}>
                            {SCOPE_KEY[s] ? t(`settings.tokens.scope.${SCOPE_KEY[s]}`) : s}
                          </Badge>
                        ))}
                      </span>
                    </td>
                    <td className={`${td} lx-num text-muted`}>{formatDate(tk.createdAt, i18n.language)}</td>
                    <td className={`${td} lx-num text-muted`}>
                      {tk.lastUsedAt
                        ? formatDateTime(tk.lastUsedAt, i18n.language)
                        : t('settings.tokens.never')}
                    </td>
                    <td className={`${td} lx-num text-muted`}>
                      {expired ? (
                        <Badge tone="warning">{t('settings.tokens.expired')}</Badge>
                      ) : tk.expiresAt ? (
                        formatDate(tk.expiresAt, i18n.language)
                      ) : (
                        t('settings.tokens.noExpiry')
                      )}
                    </td>
                    <td className={`${td} w-10 text-right`}>
                      <ConfirmDialog
                        trigger={
                          <IconButton
                            size="sm"
                            tone="danger"
                            label={t('settings.tokens.revoke', { name: tk.name })}
                            icon={<Trash2 strokeWidth={1.5} />}
                          />
                        }
                        title={t('settings.tokens.revokeTitle', { name: tk.name })}
                        body={t('settings.tokens.revokeBody')}
                        confirmLabel={t('settings.tokens.revokeConfirm')}
                        cancelLabel={t('common.cancel')}
                        tone="danger"
                        onConfirm={() => revoke.mutateAsync(tk.id).catch(() => undefined)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function CreateTokenButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <Button size="sm" icon={<Plus strokeWidth={1.5} />} onClick={onClick}>
      {t('settings.tokens.create')}
    </Button>
  );
}

/** Erstellen und einmaliges Anzeigen: Das Geheimnis lebt nur im Zustand dieses Dialogs und verschwindet beim Schließen. */
function CreateTokenDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<Scope[]>(['question-sets:read']);
  const [expiry, setExpiry] = useState<Expiry>('never');
  const [scopeError, setScopeError] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => {
      const days = EXPIRY[expiry];
      return api.post<{ id: string; token: string }>('/api/auth/api-tokens', {
        name: name.trim(),
        scopes: TOKEN_SCOPES.filter((s) => scopes.includes(s)),
        ...(days ? { expiresAt: new Date(Date.now() + days * DAY).toISOString() } : {}),
      });
    },
    onSuccess: async (res) => {
      setSecret(res.token);
      await client.invalidateQueries({ queryKey: ['api-tokens'] });
    },
  });

  const reset = () => {
    setName('');
    setScopes(['question-sets:read']);
    setExpiry('never');
    setScopeError(false);
    setSecret(null);
    create.reset();
  };
  const setOpen = (v: boolean) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (scopes.length === 0) {
      setScopeError(true);
      return;
    }
    create.mutate();
  };

  const toggle = (s: Scope, on: boolean) => {
    setScopeError(false);
    setScopes((prev) => (on ? [...new Set([...prev, s])] : prev.filter((x) => x !== s)));
  };

  const createError =
    create.error instanceof ApiError && create.error.code === 'TOKEN_LIMIT'
      ? t('settings.tokens.limit')
      : create.error
        ? errorMessage(t, create.error)
        : null;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={secret ? t('settings.tokens.createdTitle') : t('settings.tokens.dialogTitle')}
      description={secret ? undefined : t('settings.tokens.dialogBody')}
      closeLabel={t('common.close')}
      footer={
        secret ? (
          <Button
            variant="primary"
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('settings.tokens.done')}
          </Button>
        ) : undefined
      }
    >
      {secret ? (
        <>
          <p className="flex items-start gap-2 rounded-sm border border-warning/40 bg-warning-soft px-3 py-2 text-sm font-medium text-warning">
            <TriangleAlert aria-hidden strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" />
            {t('settings.tokens.secretWarning')}
          </p>
          <SecretField label={t('settings.tokens.secretLabel')} value={secret} />
        </>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4">
          {createError ? <FormAlert>{createError}</FormAlert> : null}
          <Field label={t('settings.tokens.name')}>
            <Input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder={t('settings.tokens.namePlaceholder')}
              maxLength={80}
              autoFocus
              required
            />
          </Field>
          <fieldset className="grid gap-2" aria-describedby={scopeError ? 'token-scope-error' : undefined}>
            <legend className="pb-1.5 text-[0.8125rem] font-medium text-ink">
              {t('settings.tokens.scopes')}
            </legend>
            {TOKEN_SCOPES.map((s) => (
              <label key={s} className="flex cursor-pointer items-start gap-3 rounded-sm py-1">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-accent"
                  checked={scopes.includes(s)}
                  onChange={(e) => {
                    toggle(s, e.target.checked);
                  }}
                />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium text-ink">
                    {t(`settings.tokens.scope.${SCOPE_KEY[s] ?? s}`)}
                  </span>
                  <span className="text-[0.8125rem] text-muted">
                    {t(`settings.tokens.scopeHint.${SCOPE_KEY[s] ?? s}`)}
                  </span>
                </span>
              </label>
            ))}
            {scopeError ? (
              <p id="token-scope-error" role="alert" className="text-[0.8125rem] font-medium text-danger">
                {t('settings.tokens.scopesRequired')}
              </p>
            ) : null}
          </fieldset>
          <Field label={t('settings.tokens.expiry')}>
            <Select
              value={expiry}
              onChange={(e) => {
                setExpiry(e.target.value as Expiry);
              }}
              options={(Object.keys(EXPIRY) as Expiry[]).map((k) => ({
                value: k,
                label: t(`settings.tokens.expiryOption.${k}`),
              }))}
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button
              onClick={() => {
                setOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" busy={create.isPending} disabled={!name.trim()}>
              {t('settings.tokens.create')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
