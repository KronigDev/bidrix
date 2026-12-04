import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { Ban, KeyRound, LogOut, Pencil, RotateCcw, UserPlus, Users as UsersIcon } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { useMe, type Role } from '../../lib/queries.ts';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  cx,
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
import { PASSWORD_MAX, PASSWORD_MIN } from '../settings/PasswordForm.tsx';
import { formatDate } from '../settings/format.ts';
import { row, td, th } from '../settings/Section.tsx';
import { SecretField } from '../settings/SecretField.tsx';

export interface AdminUser {
  id: string;
  username: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

const USERNAME = /^[\p{L}\p{N}_.-]{3,40}$/u;
const KEY = ['admin', 'users'] as const;

/** Fehlermeldung mit Verwaltungs-Sonderfällen (letzter Admin, vergebener Name). */
export function adminError(t: TFunction, e: unknown): string {
  if (e instanceof ApiError && e.code === 'LAST_ADMIN') return t('admin.lastAdmin');
  if (e instanceof ApiError && e.code === 'CONFLICT') return t('admin.usernameTaken');
  return errorMessage(t, e);
}

export function Users() {
  const { t, i18n } = useTranslation();
  const me = useMe().data;
  const client = useQueryClient();
  const [dialog, setDialog] = useState<{ mode: 'create' } | { mode: 'edit'; user: AdminUser } | null>(null);
  const [otp, setOtp] = useState<{ name: string; password: string } | null>(null);
  const users = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<{ users: AdminUser[] }>('/api/admin/users')).users,
  });
  const refresh = () => client.invalidateQueries({ queryKey: KEY });

  /** Für ConfirmDialog: Fehler als Toast melden, Dialog trotzdem schließen. */
  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      toast(success, 'success');
    } catch (e) {
      toast(adminError(t, e), 'danger');
    } finally {
      await refresh();
    }
  };

  const setDisabled = (u: AdminUser, disabled: boolean) =>
    run(
      () => api.patch(`/api/admin/users/${encodeURIComponent(u.id)}`, { disabled }),
      t(disabled ? 'admin.users.disabledDone' : 'admin.users.enabled', { name: u.username }),
    );
  const resetPassword = async (u: AdminUser) => {
    try {
      const r = await api.post<{ oneTimePassword: string }>(
        `/api/admin/users/${encodeURIComponent(u.id)}/reset-password`,
      );
      setOtp({ name: u.username, password: r.oneTimePassword });
    } catch (e) {
      toast(adminError(t, e), 'danger');
    } finally {
      await refresh();
    }
  };

  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button
          variant="primary"
          size="sm"
          icon={<UserPlus strokeWidth={1.5} />}
          onClick={() => {
            setDialog({ mode: 'create' });
          }}
        >
          {t('admin.users.create')}
        </Button>
      </div>
      {users.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : users.isError ? (
        <FormAlert>{t('admin.loadError')}</FormAlert>
      ) : users.data.length === 0 ? (
        <EmptyState icon={<UsersIcon strokeWidth={1.5} />} title={t('admin.users.create')} />
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr>
                <th className={th}>{t('admin.users.colName')}</th>
                <th className={th}>{t('admin.users.colRole')}</th>
                <th className={th}>{t('admin.users.colStatus')}</th>
                <th className={th}>{t('admin.users.colCreated')}</th>
                <th className={th}>
                  <span className="sr-only">{t('common.more')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.data.map((u) => {
                const self = u.id === me?.id;
                return (
                  <tr key={u.id} className={cx(row, u.disabled && 'text-muted')}>
                    <td className={td}>
                      <span className="inline-flex items-center gap-2.5">
                        <Avatar seed={u.id} name={u.username} size={28} />
                        <span
                          className={cx('font-medium', u.disabled ? 'text-muted line-through' : 'text-ink')}
                        >
                          {u.username}
                        </span>
                        {self ? <Badge tone="accent">{t('admin.users.you')}</Badge> : null}
                      </span>
                    </td>
                    <td className={cx(td, 'text-muted')}>{t(`admin.users.roles.${u.role}`)}</td>
                    <td className={td}>
                      <span className="flex flex-wrap gap-1">
                        {u.disabled ? (
                          <Badge tone="danger" icon={<Ban aria-hidden strokeWidth={1.5} />}>
                            {t('admin.users.disabled')}
                          </Badge>
                        ) : (
                          <Badge tone="success">{t('admin.users.active')}</Badge>
                        )}
                        {u.mustChangePassword && !u.disabled ? (
                          <Badge tone="warning" icon={<KeyRound aria-hidden strokeWidth={1.5} />}>
                            {t('admin.users.mustChange')}
                          </Badge>
                        ) : null}
                      </span>
                    </td>
                    <td className={cx(td, 'lx-num text-muted')}>{formatDate(u.createdAt, i18n.language)}</td>
                    <td className={cx(td, 'whitespace-nowrap text-right')}>
                      <span className="inline-flex gap-1">
                        <IconButton
                          size="sm"
                          label={t('admin.users.edit', { name: u.username })}
                          icon={<Pencil strokeWidth={1.5} />}
                          onClick={() => {
                            setDialog({ mode: 'edit', user: u });
                          }}
                        />
                        {self ? null : (
                          <>
                            <ConfirmDialog
                              trigger={
                                <IconButton
                                  size="sm"
                                  label={t('admin.users.reset', { name: u.username })}
                                  icon={<KeyRound strokeWidth={1.5} />}
                                />
                              }
                              title={t('admin.users.resetTitle', { name: u.username })}
                              body={t('admin.users.resetBody')}
                              confirmLabel={t('admin.users.resetConfirm')}
                              cancelLabel={t('common.cancel')}
                              onConfirm={() => resetPassword(u)}
                            />
                            <ConfirmDialog
                              trigger={
                                <IconButton
                                  size="sm"
                                  label={t('admin.users.logout', { name: u.username })}
                                  icon={<LogOut strokeWidth={1.5} />}
                                />
                              }
                              title={t('admin.users.logoutTitle', { name: u.username })}
                              body={t('admin.users.logoutBody', { name: u.username })}
                              confirmLabel={t('admin.users.logoutConfirm')}
                              cancelLabel={t('common.cancel')}
                              onConfirm={() =>
                                run(
                                  () => api.del(`/api/admin/users/${encodeURIComponent(u.id)}/sessions`),
                                  t('admin.users.loggedOut', { name: u.username }),
                                )
                              }
                            />
                            {u.disabled ? (
                              <IconButton
                                size="sm"
                                label={t('admin.users.enable', { name: u.username })}
                                icon={<RotateCcw strokeWidth={1.5} />}
                                onClick={() => void setDisabled(u, false)}
                              />
                            ) : (
                              <ConfirmDialog
                                trigger={
                                  <IconButton
                                    size="sm"
                                    tone="danger"
                                    label={t('admin.users.disable', { name: u.username })}
                                    icon={<Ban strokeWidth={1.5} />}
                                  />
                                }
                                title={t('admin.users.disableTitle', { name: u.username })}
                                body={t('admin.users.disableBody', { name: u.username })}
                                confirmLabel={t('admin.users.disableConfirm')}
                                cancelLabel={t('common.cancel')}
                                tone="danger"
                                onConfirm={() => setDisabled(u, true)}
                              />
                            )}
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {dialog ? (
        <UserDialog
          key={dialog.mode === 'edit' ? dialog.user.id : 'new'}
          user={dialog.mode === 'edit' ? dialog.user : null}
          onClose={() => {
            setDialog(null);
          }}
          onOneTimePassword={setOtp}
        />
      ) : null}
      <Dialog
        open={otp !== null}
        onOpenChange={(v) => {
          if (!v) setOtp(null);
        }}
        title={t('admin.users.otpTitle', { name: otp?.name ?? '' })}
        description={t('admin.users.otpBody', { name: otp?.name ?? '' })}
        closeLabel={t('common.close')}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              setOtp(null);
            }}
          >
            {t('common.close')}
          </Button>
        }
      >
        {otp ? <SecretField label={t('admin.users.otpLabel')} value={otp.password} /> : null}
      </Dialog>
    </div>
  );
}

function UserDialog({
  user,
  onClose,
  onOneTimePassword,
}: {
  user: AdminUser | null;
  onClose: () => void;
  onOneTimePassword: (v: { name: string; password: string }) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [username, setUsername] = useState(user?.username ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'moderator');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const save = useMutation({
    mutationFn: async () => {
      const name = username.trim();
      if (user) {
        const patch = {
          ...(name !== user.username ? { username: name } : {}),
          ...(role !== user.role ? { role } : {}),
        };
        if (Object.keys(patch).length > 0)
          await api.patch(`/api/admin/users/${encodeURIComponent(user.id)}`, patch);
        return null;
      }
      return api.post<{ user: AdminUser; oneTimePassword?: string }>('/api/admin/users', {
        username: name,
        role,
        ...(password ? { password } : {}),
      });
    },
    onSuccess: async (res) => {
      await client.invalidateQueries({ queryKey: KEY });
      if (res?.oneTimePassword) onOneTimePassword({ name: res.user.username, password: res.oneTimePassword });
      else
        toast(user ? t('admin.users.saved') : t('admin.users.created', { name: username.trim() }), 'success');
      onClose();
    },
  });

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (!USERNAME.test(username.trim())) found.username = t('admin.users.usernameInvalid');
    if (!user && password && (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)) {
      found.password = t('admin.users.passwordInvalid', { min: PASSWORD_MIN, max: PASSWORD_MAX });
    }
    setErrors(found);
    if (Object.keys(found).length === 0) save.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
      title={user ? t('admin.users.editTitle', { name: user.username }) : t('admin.users.createTitle')}
      description={user ? undefined : t('admin.users.createBody')}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} noValidate className="grid gap-4">
        {save.error ? <FormAlert>{adminError(t, save.error)}</FormAlert> : null}
        <Field label={t('admin.users.username')} hint={t('admin.users.usernameHint')} error={errors.username}>
          <Input
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
            }}
            autoComplete="off"
            maxLength={40}
            autoFocus
            required
          />
        </Field>
        <Field label={t('admin.users.role')}>
          <Select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as Role);
            }}
            options={(['moderator', 'admin'] as const).map((r) => ({
              value: r,
              label: t(`admin.users.roles.${r}`),
            }))}
          />
        </Field>
        {user ? null : (
          <Field
            label={`${t('admin.users.password')} (${t('common.optional')})`}
            hint={t('admin.users.passwordHint', { min: PASSWORD_MIN, max: PASSWORD_MAX })}
            error={errors.password}
          >
            <Input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
              autoComplete="new-password"
            />
          </Field>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>
            {user ? t('common.save') : t('admin.users.createSubmit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
