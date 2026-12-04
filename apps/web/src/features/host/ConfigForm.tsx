import { GameConfigSchema, type GameConfig } from '@bidrix/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, Input, Select, Switch } from '../../ui/index.ts';

export type ConfigErrors = Partial<Record<keyof GameConfig, string>>;

/** Prüft mit demselben Zod-Schema wie der Server; Fehler je Feld. */
export function validateConfig(
  value: GameConfig,
): { ok: true; config: GameConfig } | { ok: false; errors: ConfigErrors } {
  const r = GameConfigSchema.safeParse(value);
  if (r.success) return { ok: true, config: r.data };
  const errors: ConfigErrors = {};
  for (const issue of r.error.issues) {
    const key = issue.path[0] as keyof GameConfig | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
      <legend className="float-left col-span-full mb-1 text-sm font-semibold text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

interface Props {
  value: GameConfig;
  onChange: (v: GameConfig) => void;
  errors: ConfigErrors;
}

export function ConfigForm({ value, onChange, errors }: Props) {
  const { t } = useTranslation();
  const tk = (key: string): string => t(key);
  const set = <K extends keyof GameConfig>(k: K, v: GameConfig[K]) => {
    onChange({ ...value, [k]: v });
  };
  const err = (k: keyof GameConfig) => (errors[k] ? (errors[k] ?? null) : null);
  const num = (
    k: 'rounds' | 'pointsPerAnswer' | 'wrongPenalty' | 'maxWrongPerTurn' | 'minPlayers' | 'maxPlayers',
    min: number,
    max: number,
  ) => (
    <Field label={tk(`config.${k}`)} error={err(k)}>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value[k]) ? value[k] : ''}
        onChange={(e) => {
          set(k, e.target.value === '' ? Number.NaN : Number(e.target.value));
        }}
        className="lx-num"
      />
    </Field>
  );
  const seconds = (k: 'thinkingSeconds' | 'answerSeconds', fallback: number) => (
    <div className="grid gap-2">
      <Field label={tk(`config.${k}`)} error={err(k)}>
        <Input
          type="number"
          inputMode="numeric"
          disabled={value[k] === null}
          value={value[k] ?? ''}
          onChange={(e) => {
            set(k, e.target.value === '' ? Number.NaN : Number(e.target.value));
          }}
          className="lx-num"
        />
      </Field>
      <Switch
        checked={value[k] === null}
        onCheckedChange={(on) => {
          set(k, on ? null : fallback);
        }}
        label={t('config.unlimited')}
      />
    </div>
  );
  const select = <
    K extends
      | 'mode'
      | 'timeoutBehavior'
      | 'rankScoring'
      | 'tieBreak'
      | 'duplicateBehavior'
      | 'turnOrder'
      | 'disconnectBehavior',
  >(
    k: K,
    prefix: string,
    options: readonly GameConfig[K][],
  ) => (
    <Field label={tk(`config.${k}`)} error={err(k)}>
      <Select
        value={value[k]}
        onChange={(e) => {
          set(k, e.target.value as GameConfig[K]);
        }}
        options={options.map((o) => ({ value: o, label: tk(`config.${prefix}.${o}`) }))}
      />
    </Field>
  );
  const toggle = (
    k:
      | 'autoEndThinking'
      | 'lockNotesAfterThinking'
      | 'showAnswerCount'
      | 'showWrongAnswersPublicly'
      | 'allowLateJoin',
  ) => (
    <div className="sm:col-span-2">
      <Switch
        checked={value[k]}
        onCheckedChange={(v) => {
          set(k, v);
        }}
        label={tk(`config.${k}`)}
      />
    </div>
  );

  return (
    <div className="grid gap-6">
      <Group title={t('config.groups.mode')}>
        {select('mode', 'modes', ['classic', 'round_robin', 'ranking'])}
        {num('rounds', 1, 50)}
      </Group>
      <Group title={t('config.groups.time')}>
        {seconds('thinkingSeconds', 60)}
        {seconds('answerSeconds', 30)}
        {select('timeoutBehavior', 'timeout', ['auto', 'manual'])}
        {toggle('autoEndThinking')}
        {toggle('lockNotesAfterThinking')}
      </Group>
      <Group title={t('config.groups.points')}>
        {num('pointsPerAnswer', 1, 100)}
        {num('wrongPenalty', 0, 100)}
        {select('rankScoring', 'rank', ['flat', 'ascending', 'descending'])}
        {select('tieBreak', 'tie', ['shared', 'tiebreak_round'])}
      </Group>
      <Group title={t('config.groups.flow')}>
        {select('turnOrder', 'order', ['rotate', 'random', 'join', 'score', 'manual'])}
        {num('maxWrongPerTurn', 1, 5)}
        {select('duplicateBehavior', 'duplicate', ['next', 'retry'])}
        {select('disconnectBehavior', 'disconnect', ['wait', 'skip'])}
        <Field
          label={t('config.maxAttemptsPerRound')}
          hint={t('config.maxAttemptsHint')}
          error={err('maxAttemptsPerRound')}
        >
          <Input
            type="number"
            inputMode="numeric"
            value={value.maxAttemptsPerRound ?? ''}
            onChange={(e) => {
              set('maxAttemptsPerRound', e.target.value === '' ? null : Number(e.target.value));
            }}
            className="lx-num"
          />
        </Field>
        <Field label={t('config.fuzzyThreshold')} hint={t('config.fuzzyHint')} error={err('fuzzyThreshold')}>
          <Input
            type="number"
            step="0.05"
            min={0.5}
            max={1}
            value={value.fuzzyThreshold}
            onChange={(e) => {
              set('fuzzyThreshold', Number(e.target.value));
            }}
            className="lx-num"
          />
        </Field>
      </Group>
      <Group title={t('config.groups.display')}>
        {toggle('showAnswerCount')}
        {toggle('showWrongAnswersPublicly')}
      </Group>
      <Group title={t('config.groups.players')}>
        {num('minPlayers', 1, 64)}
        {num('maxPlayers', 1, 64)}
        {toggle('allowLateJoin')}
      </Group>
    </div>
  );
}

/** Kurzfassung für Lobby/Liste, z. B. „5 Runden · Klassisch · Überlegen 60 s · Antworten 30 s“. */
export function useConfigSummary(c: GameConfig): string {
  const { t } = useTranslation();
  const secs = (v: number | null) => (v === null ? t('config.unlimited') : `${String(v)} s`);
  return t('config.summary', {
    rounds: c.rounds,
    mode: t(`config.modes.${c.mode}`).split(' – ')[0] ?? c.mode,
    thinking: secs(c.thinkingSeconds),
    answer: secs(c.answerSeconds),
  });
}
