import { DEFAULT_GAME_CONFIG, type GameConfig } from '@bidrix/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Button, Field, Input, Select, Skeleton, toast } from '../../ui/index.ts';
import { ConfigForm, ModeChoice, validateConfig, type ConfigErrors } from '../host/ConfigForm.tsx';
import { FormAlert } from '../public/AuthPanel.tsx';
import { formatNumber } from '../settings/format.ts';
import { Section } from '../settings/Section.tsx';

export interface InstanceSettingsValues {
  notesRetentionHours: number;
  historyRetentionDays: number;
  eventsRetentionDays: number;
  maxRooms: number;
  maxPlayersPerRoom: number;
  defaultLanguage: 'de' | 'en';
  /** Spielvorgaben für neue Räume (ältere Server liefern sie nicht). */
  gameDefaults?: GameConfig;
}
type NumericKey = Exclude<keyof InstanceSettingsValues, 'defaultLanguage' | 'gameDefaults'>;

/** Grenzen wie `InstanceSettingsSchema` im Server (`apps/server/src/admin/settings.ts`). */
export const SETTING_LIMITS: Record<NumericKey, { min: number; max: number }> = {
  notesRetentionHours: { min: 0, max: 24 * 365 },
  historyRetentionDays: { min: 1, max: 3650 },
  eventsRetentionDays: { min: 1, max: 3650 },
  maxRooms: { min: 1, max: 10_000 },
  maxPlayersPerRoom: { min: 2, max: 64 },
};
const GROUPS: { title: string; body: string; keys: NumericKey[] }[] = [
  {
    title: 'admin.instance.retention',
    body: 'admin.instance.retentionBody',
    keys: ['notesRetentionHours', 'historyRetentionDays', 'eventsRetentionDays'],
  },
  {
    title: 'admin.instance.limits',
    body: 'admin.instance.limitsBody',
    keys: ['maxRooms', 'maxPlayersPerRoom'],
  },
];
const KEY = ['admin', 'settings'] as const;

export function InstanceSettings() {
  const { t } = useTranslation();
  const settings = useQuery({
    queryKey: KEY,
    queryFn: async () =>
      (await api.get<{ settings: InstanceSettingsValues }>('/api/admin/settings')).settings,
  });
  if (settings.isPending) return <Skeleton className="h-64 w-full" />;
  if (settings.isError) return <FormAlert>{t('admin.loadError')}</FormAlert>;
  return <SettingsForm initial={settings.data} />;
}

function SettingsForm({ initial }: { initial: InstanceSettingsValues }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const range = (k: NumericKey) => ({
    min: formatNumber(SETTING_LIMITS[k].min, i18n.language),
    max: formatNumber(SETTING_LIMITS[k].max, i18n.language),
  });
  const toDraft = (v: InstanceSettingsValues) =>
    Object.fromEntries((Object.keys(SETTING_LIMITS) as NumericKey[]).map((k) => [k, String(v[k])])) as Record<
      NumericKey,
      string
    >;
  const [draft, setDraft] = useState(() => toDraft(initial));
  const [language, setLanguage] = useState(initial.defaultLanguage);
  const [game, setGame] = useState<GameConfig>(initial.gameDefaults ?? DEFAULT_GAME_CONFIG);
  const [gameErrors, setGameErrors] = useState<ConfigErrors>({});
  const [errors, setErrors] = useState<Partial<Record<NumericKey, string>>>({});
  const save = useMutation({
    mutationFn: (body: InstanceSettingsValues) =>
      api.put<{ settings: InstanceSettingsValues }>('/api/admin/settings', body),
    onSuccess: (res) => {
      client.setQueryData(KEY, res.settings);
      setDraft(toDraft(res.settings));
      if (res.settings.gameDefaults) setGame(res.settings.gameDefaults);
      toast(t('admin.instance.saved'), 'success');
    },
  });

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const found: typeof errors = {};
    const values = {} as Record<NumericKey, number>;
    for (const k of Object.keys(SETTING_LIMITS) as NumericKey[]) {
      const { min, max } = SETTING_LIMITS[k];
      const raw = draft[k].trim();
      const n = Number(raw);
      if (!/^\d+$/u.test(raw) || n < min || n > max) found[k] = t('admin.instance.range', range(k));
      else values[k] = n;
    }
    setErrors(found);
    const checked = validateConfig({ ...game, questionIds: null, shuffleQuestions: false });
    setGameErrors(checked.ok ? {} : checked.errors);
    if (Object.keys(found).length === 0 && checked.ok)
      save.mutate({ ...values, defaultLanguage: language, gameDefaults: checked.config });
  };

  const reset = () => {
    setDraft(toDraft(initial));
    setLanguage(initial.defaultLanguage);
    setGame(initial.gameDefaults ?? DEFAULT_GAME_CONFIG);
    setGameErrors({});
    setErrors({});
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="[&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-2"
    >
      {save.error ? <FormAlert>{errorMessage(t, save.error)}</FormAlert> : null}
      {GROUPS.map((g) => (
        <Section key={g.title} title={t(g.title)} body={t(g.body)}>
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            {g.keys.map((k) => (
              <Field
                key={k}
                label={t(`admin.instance.${k}`)}
                hint={
                  errors[k]
                    ? undefined
                    : k === 'notesRetentionHours'
                      ? t('admin.instance.notesRetentionHoursHint')
                      : t('admin.instance.rangeHint', range(k))
                }
                error={errors[k]}
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={SETTING_LIMITS[k].min}
                  max={SETTING_LIMITS[k].max}
                  step={1}
                  value={draft[k]}
                  className="lx-num"
                  onChange={(e) => {
                    setDraft((d) => ({ ...d, [k]: e.target.value }));
                  }}
                />
              </Field>
            ))}
          </div>
        </Section>
      ))}
      <Section title={t('admin.instance.defaults')} body={t('admin.instance.defaultsBody')}>
        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          <Field label={t('admin.instance.defaultLanguage')}>
            <Select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value === 'en' ? 'en' : 'de');
              }}
              options={[
                { value: 'de', label: t('lang.de') },
                { value: 'en', label: t('lang.en') },
              ]}
            />
          </Field>
        </div>
      </Section>
      <Section title={t('admin.instance.game')} body={t('admin.instance.gameBody')}>
        <div className="grid max-w-3xl gap-7">
          <ModeChoice
            value={game.teamMode}
            onChange={(m) => {
              setGame({ ...game, teamMode: m });
            }}
          />
          <ConfigForm value={game} onChange={setGame} errors={gameErrors} />
          <div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setGame(DEFAULT_GAME_CONFIG);
                setGameErrors({});
              }}
            >
              {t('admin.instance.gameReset')}
            </Button>
          </div>
        </div>
      </Section>
      <div className="sticky bottom-0 z-10 -mx-1 flex justify-end gap-2 border-t border-line bg-bg px-1 py-4">
        <Button onClick={reset}>{t('admin.instance.reset')}</Button>
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
