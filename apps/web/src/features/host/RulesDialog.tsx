import type { GameConfig } from '@bidrix/shared';
import { useMutation } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '../../lib/errors.ts';
import { Button, Dialog, toast } from '../../ui/index.ts';
import { FormAlert } from '../public/AuthPanel.tsx';
import { ConfigForm, ModeChoice, validateConfig, type ConfigErrors } from './ConfigForm.tsx';
import { lobbyApi } from './lobbyApi.ts';

/** Regeln in der Lobby ändern (auch Teams ↔ Einzeln); der Server baut die Lobby daraus neu auf. */
export function RulesDialog({ roomId, config }: { roomId: string; config: GameConfig }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(config);
  const [errors, setErrors] = useState<ConfigErrors>({});
  const save = useMutation({
    mutationFn: (c: GameConfig) => lobbyApi.updateConfig(roomId, c),
    onSuccess: () => {
      setOpen(false);
      toast(t('config.saved'), 'success');
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValue(config);
          setErrors({});
          save.reset();
        }
      }}
      trigger={
        <Button size="sm" variant="ghost" icon={<SlidersHorizontal strokeWidth={1.5} />}>
          {t('config.edit')}
        </Button>
      }
      title={t('config.editTitle')}
      description={t('config.editHint')}
      closeLabel={t('common.close')}
      wide
    >
      <form
        noValidate
        className="grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          const v = validateConfig(value);
          if (!v.ok) {
            setErrors(v.errors);
            return;
          }
          setErrors({});
          save.mutate(v.config);
        }}
      >
        {save.error ? <FormAlert>{errorMessage(t, save.error)}</FormAlert> : null}
        <ModeChoice
          value={value.teamMode}
          onChange={(m) => {
            setValue({ ...value, teamMode: m });
          }}
        />
        <ConfigForm value={value} onChange={setValue} errors={errors} />
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" busy={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
