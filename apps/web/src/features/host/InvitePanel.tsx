import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Button, ConfirmDialog, Field, IconButton, Input, Switch, toast } from '../../ui/index.ts';

export interface RoomInfo {
  id: string;
  code: string;
  name: string;
  status: string;
  locked: boolean;
  hasPin: boolean;
  spectatorsEnabled: boolean;
  questionSetId: string;
  spectatorToken: string | null;
  displayToken: string | null;
  joinUrl: string;
  createdAt: string;
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done, 'success');
  } catch {
    /* Zwischenablage gesperrt: Feld ist markierbar */
  }
}

function CopyField({
  label,
  value,
  onRotate,
  rotating,
}: {
  label: string;
  value: string;
  onRotate?: () => void;
  rotating?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid gap-1.5">
      <span id={id} className="text-[0.8125rem] font-medium">
        {label}
      </span>
      <div className="flex gap-1.5">
        <Input
          readOnly
          value={value}
          aria-labelledby={id}
          onFocus={(e) => {
            e.target.select();
          }}
          className="h-9 min-w-0 font-mono text-xs"
        />
        <IconButton
          label={t('lobby.copy')}
          icon={<Copy strokeWidth={1.5} />}
          size="sm"
          onClick={() => void copy(value, t('lobby.copied'))}
          className="size-9"
        />
        {onRotate ? (
          <IconButton
            label={t('lobby.rotate')}
            icon={<RefreshCw strokeWidth={1.5} />}
            size="sm"
            disabled={rotating}
            onClick={onRotate}
            className="size-9"
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * Einladen, Links und Zugang. `part` teilt das Paneel, damit die Lobby den Raumcode auf kleinen Bildschirmen vor der
 * Teamtafel zeigen kann und die Verwaltung danach.
 */
export function InvitePanel({ room, part = 'all' }: { room: RoomInfo; part?: 'all' | 'invite' | 'manage' }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const origin = window.location.origin;
  const [pin, setPin] = useState('');
  const patchRoom = (patch: Partial<RoomInfo>) => {
    client.setQueryData<{ room: RoomInfo }>(['room', room.id], (d) =>
      d ? { ...d, room: { ...d.room, ...patch } } : d,
    );
  };
  const onError = (e: unknown) => toast(errorMessage(t, e), 'danger');
  const rotate = useMutation({
    mutationFn: (kind: 'spectate' | 'display') =>
      api.post<{ token: string }>(`/api/rooms/${room.id}/links/rotate`, { kind }),
    onSuccess: (r, kind) => {
      patchRoom(kind === 'display' ? { displayToken: r.token } : { spectatorToken: r.token });
      toast(t('lobby.rotated'), 'success');
    },
    onError,
  });
  const newCode = useMutation({
    mutationFn: () => api.post<{ code: string }>(`/api/rooms/${room.id}/invitation/rotate`),
    onSuccess: (r) => {
      patchRoom({ code: r.code, joinUrl: room.joinUrl.replace(room.code, r.code) });
    },
    onError,
  });
  const lock = useMutation({
    mutationFn: (locked: boolean) => api.post<{ locked: boolean }>(`/api/rooms/${room.id}/lock`, { locked }),
    onSuccess: (r) => {
      patchRoom({ locked: r.locked });
    },
    onError,
  });
  const setPinM = useMutation({
    mutationFn: (value: string | null) => api.patch(`/api/rooms/${room.id}`, { pin: value }),
    onSuccess: (_r, value) => {
      patchRoom({ hasPin: value !== null });
      setPin('');
    },
    onError,
  });
  const close = useMutation({
    mutationFn: () => api.post(`/api/rooms/${room.id}/close`),
    onSuccess: () => {
      window.location.assign('/app');
    },
    onError,
  });

  return (
    <div className="grid min-w-0 gap-6">
      {part === 'manage' ? null : (
        <section aria-labelledby="invite-h" className="grid gap-4">
          <h2 id="invite-h" className="text-sm font-semibold">
            {t('lobby.invite')}
          </h2>
          <div className="lx-board grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-md bg-board p-4 text-board-ink">
            <div className="grid gap-1">
              <span className="text-xs text-board-muted">{t('lobby.code')}</span>
              <span className="lx-num font-mono text-4xl font-bold tracking-[0.18em]">{room.code}</span>
              <button
                type="button"
                onClick={() => {
                  newCode.mutate();
                }}
                className="justify-self-start text-xs text-board-muted underline hover:text-board-ink"
              >
                {t('lobby.newCode')}
              </button>
            </div>
            <img
              src={`/api/rooms/${room.id}/qr.svg`}
              alt={t('lobby.qr')}
              className="size-28 rounded-sm bg-white p-1.5"
              width={112}
              height={112}
            />
          </div>
          <CopyField label={t('lobby.joinUrl')} value={room.joinUrl} />
        </section>
      )}
      {part === 'invite' ? null : (
        <>
          <section aria-labelledby="links-h" className="grid gap-3 border-t border-line pt-5">
            <h2 id="links-h" className="text-sm font-semibold">
              {t('lobby.links')}
            </h2>
            {room.displayToken ? (
              <CopyField
                label={t('lobby.displayLink')}
                value={`${origin}/display/${room.displayToken}`}
                onRotate={() => {
                  rotate.mutate('display');
                }}
                rotating={rotate.isPending && rotate.variables === 'display'}
              />
            ) : null}
            {room.spectatorsEnabled && room.spectatorToken ? (
              <CopyField
                label={t('lobby.spectatorLink')}
                value={`${origin}/watch/${room.spectatorToken}`}
                onRotate={() => {
                  rotate.mutate('spectate');
                }}
                rotating={rotate.isPending && rotate.variables === 'spectate'}
              />
            ) : (
              <p className="text-sm text-muted">{t('lobby.spectatorsOff')}</p>
            )}
          </section>

          <section aria-labelledby="access-h" className="grid gap-4 border-t border-line pt-5">
            <h2 id="access-h" className="text-sm font-semibold">
              {t('lobby.access')}
            </h2>
            <Switch
              checked={room.locked}
              onCheckedChange={(v) => {
                lock.mutate(v);
              }}
              label={t('lobby.locked')}
              hint={t('lobby.lockedHint')}
              disabled={lock.isPending}
            />
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (/^\d{4,12}$/u.test(pin)) setPinM.mutate(pin);
              }}
            >
              <Field
                label={`${t('lobby.pin')} · ${room.hasPin ? t('lobby.pinSet') : t('lobby.pinNone')}`}
                className="grid min-w-32 flex-1 gap-1.5"
              >
                <Input
                  value={pin}
                  inputMode="numeric"
                  maxLength={12}
                  onChange={(e) => {
                    setPin(e.target.value.replace(/\D/gu, ''));
                  }}
                  className="h-9 font-mono tracking-widest"
                />
              </Field>
              <Button
                type="submit"
                size="sm"
                className="h-9"
                disabled={!/^\d{4,12}$/u.test(pin)}
                busy={setPinM.isPending && setPinM.variables !== null}
              >
                {t('lobby.pinSave')}
              </Button>
              {room.hasPin ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-9"
                  onClick={() => {
                    setPinM.mutate(null);
                  }}
                >
                  {t('lobby.pinRemove')}
                </Button>
              ) : null}
            </form>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" className="justify-self-start text-danger">
                  {t('lobby.closeRoom')}
                </Button>
              }
              title={t('lobby.closeTitle')}
              body={t('lobby.closeBody')}
              confirmLabel={t('lobby.closeRoom')}
              cancelLabel={t('common.cancel')}
              tone="danger"
              onConfirm={() => close.mutateAsync()}
            />
          </section>
        </>
      )}
    </div>
  );
}
