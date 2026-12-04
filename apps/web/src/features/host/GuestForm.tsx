import type { SideState } from '@bidrix/game-engine';
import { useMutation } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../lib/errors.ts';
import { Button, Field, Input, Select, toast } from '../../ui/index.ts';
import { lobbyApi } from './lobbyApi.ts';

/**
 * Gastspieler ohne Gerät anlegen (mündliches Spiel). Im Teammodus optional gleich einem Team zuordnen; der Fehler
 * „Name vergeben“ steht direkt am Namensfeld.
 */
export function GuestForm({ roomId, teams }: { roomId: string; teams: SideState[] | null }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [teamId, setTeamId] = useState('');
  const add = useMutation({
    mutationFn: async (v: { name: string; teamId: string }) => {
      const r = await lobbyApi.addGuest(roomId, v.name);
      if (v.teamId) await lobbyApi.assignTeam(roomId, r.participant.id, v.teamId);
      return r.participant;
    },
    onSuccess: (p) => {
      setName('');
      toast(t('lobby.guestAdded', { name: p.name }), 'success');
    },
  });
  return (
    <form
      aria-label={t('lobby.guestForm')}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        add.mutate({ name: name.trim(), teamId });
      }}
      className="grid gap-3"
    >
      <div className="grid gap-0.5">
        <h3 className="text-sm font-semibold">{t('lobby.guestForm')}</h3>
        <p className="text-[0.8125rem] text-muted">{t('lobby.guestFormHint')}</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Field
          label={t('lobby.guestName')}
          error={add.error ? errorMessage(t, add.error) : null}
          className="grid min-w-40 flex-[2_1_10rem] gap-1.5"
        >
          <Input
            value={name}
            maxLength={32}
            onChange={(e) => {
              setName(e.target.value);
              if (add.error) add.reset();
            }}
            className="h-10"
          />
        </Field>
        {teams ? (
          <Field label={t('lobby.guestTeam')} className="grid min-w-36 flex-[1_1_8rem] gap-1.5">
            <Select
              value={teamId}
              onChange={(e) => {
                setTeamId(e.target.value);
              }}
              options={[
                { value: '', label: t('lobby.noTeam') },
                ...teams.map((x) => ({ value: x.id, label: x.name })),
              ]}
            />
          </Field>
        ) : null}
        <Button
          type="submit"
          icon={<UserPlus strokeWidth={1.5} />}
          busy={add.isPending}
          disabled={!name.trim()}
          className="mt-[1.625rem]"
        >
          {t('lobby.guestAdd')}
        </Button>
      </div>
    </form>
  );
}
