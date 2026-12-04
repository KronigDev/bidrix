import { GameConfigSchema, type GameConfig } from '@bidrix/shared';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx, Field, Input, Select, Switch } from '../../ui/index.ts';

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

type TeamMode = GameConfig['teamMode'];

/** Spielweise Teams/Einzeln als zwei große Optionen mit Erklärung; native Radios für Tastatur und Screenreader. */
export function ModeChoice({ value, onChange }: { value: TeamMode; onChange: (v: TeamMode) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const modes: TeamMode[] = ['teams', 'solo'];
  return (
    <div role="radiogroup" aria-labelledby={`${id}-l`} className="grid gap-2">
      <span id={`${id}-l`} className="text-[0.8125rem] font-medium text-ink">
        {t('config.teamMode')}
      </span>
      <div className="grid gap-2 xs:grid-cols-2">
        {modes.map((m) => (
          <label
            key={m}
            className={cx(
              'lx-plate relative grid cursor-pointer gap-0.5 px-3.5 py-3 transition-[border-color,background-color] duration-(--lx-dur-fast) ease-out',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
              value === m ? 'border-accent-ink bg-accent-soft' : 'hover:border-line-strong',
            )}
          >
            <input
              type="radio"
              name={id}
              value={m}
              checked={value === m}
              onChange={() => {
                onChange(m);
              }}
              aria-describedby={`${id}-${m}`}
              className="peer sr-only"
            />
            <span className="flex items-center gap-2 font-semibold">
              <span
                aria-hidden
                className={cx(
                  'grid size-4 shrink-0 place-items-center rounded-full border-2',
                  value === m ? 'border-accent-ink' : 'border-state',
                )}
              >
                {value === m ? <span className="size-2 rounded-full bg-accent-ink" /> : null}
              </span>
              {t(`config.teamModes.${m}.label`)}
            </span>
            <span id={`${id}-${m}`} className="pl-6 text-[0.8125rem] text-muted">
              {t(`config.teamModes.${m}.hint`)}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-x-6 gap-y-4 border-t border-line pt-4 sm:grid-cols-2">
      <legend className="float-left col-span-full mb-1 font-display text-base font-bold text-ink">
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

type NumKey = 'rounds' | 'minBid' | 'bidIncrement' | 'maxStrikes' | 'maxPlayers';
type TimeKey = 'thinkingSeconds' | 'bidSeconds' | 'proofSeconds';
type ToggleKey =
  | 'autoEndThinking'
  | 'lockNotesAfterThinking'
  | 'duplicateIsStrike'
  | 'endProofAtTarget'
  | 'showWrongAnswersPublicly'
  | 'showAnswerCount'
  | 'allowLateJoin';
type ChoiceKey =
  | 'tieBreak'
  | 'openerRule'
  | 'maxBid'
  | 'bidTimeoutBehavior'
  | 'proofTimeoutBehavior'
  | 'successPoints'
  | 'failurePoints'
  | 'listMode'
  | 'teamSelection';

/** Optionen je Auswahl; die Texte liegen unter `config.<prefix>.<option>.label|hint`. */
const CHOICES: { [K in ChoiceKey]: { prefix: string; options: readonly GameConfig[K][] } } = {
  tieBreak: { prefix: 'tie', options: ['shared', 'tiebreak_round'] },
  openerRule: { prefix: 'opener', options: ['rotate', 'lowest_score', 'random', 'host'] },
  maxBid: { prefix: 'maxBidOptions', options: ['answer_count', 'unlimited'] },
  bidTimeoutBehavior: { prefix: 'bidTimeout', options: ['pass', 'manual'] },
  proofTimeoutBehavior: { prefix: 'proofTimeout', options: ['fail', 'manual'] },
  successPoints: { prefix: 'success', options: ['bid', 'bid_plus_extra'] },
  failurePoints: {
    prefix: 'failure',
    options: ['auto', 'opponents_full', 'opponents_half', 'none', 'bidder_minus'],
  },
  listMode: { prefix: 'listModes', options: ['private_and_team', 'team_only', 'private_only'] },
  teamSelection: { prefix: 'teamSelections', options: ['players', 'host'] },
};

/** Vorschlag, wenn ein „ohne Zeitlimit“-Feld wieder eine Zeit bekommt. */
const TIME_FALLBACK: Record<TimeKey, number> = { thinkingSeconds: 300, bidSeconds: 30, proofSeconds: 120 };

interface Props {
  value: GameConfig;
  onChange: (v: GameConfig) => void;
  errors: ConfigErrors;
}

/**
 * Alle Regelvarianten, gruppiert wie der Spielablauf. Auswahlfelder erklären die gerade gewählte Variante im Hinweis.
 * Die Spielweise (`teamMode`) wählt `ModeChoice`; Felder, die nur mit Teams Sinn ergeben, erscheinen nur dort.
 */
export function ConfigForm({ value, onChange, errors }: Props) {
  const { t } = useTranslation();
  const tk = (key: string): string => t(key);
  const teams = value.teamMode === 'teams';
  const set = <K extends keyof GameConfig>(k: K, v: GameConfig[K]) => {
    onChange({ ...value, [k]: v });
  };
  const err = (k: keyof GameConfig) => errors[k] ?? null;
  const toNumber = (raw: string) => (raw === '' ? Number.NaN : Number(raw));

  const num = (k: NumKey, min: number, max: number, hint?: string) => (
    <Field label={tk(`config.${k}`)} hint={hint} error={err(k)}>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value[k]) ? value[k] : ''}
        onChange={(e) => {
          set(k, toNumber(e.target.value));
        }}
        className="lx-num"
      />
    </Field>
  );
  const time = (k: TimeKey, hint: string) => (
    <div className="grid content-start gap-2.5">
      <Field label={tk(`config.${k}`)} hint={value[k] === null ? undefined : hint} error={err(k)}>
        <Input
          type="number"
          inputMode="numeric"
          disabled={value[k] === null}
          value={value[k] ?? ''}
          onChange={(e) => {
            set(k, toNumber(e.target.value));
          }}
          className="lx-num"
        />
      </Field>
      <Switch
        checked={value[k] === null}
        onCheckedChange={(on) => {
          set(k, on ? null : TIME_FALLBACK[k]);
        }}
        label={t('config.unlimited')}
      />
    </div>
  );
  const choice = (k: ChoiceKey) => {
    const { prefix, options } = CHOICES[k];
    return (
      <Field label={tk(`config.${k}`)} hint={tk(`config.${prefix}.${value[k]}.hint`)} error={err(k)}>
        <Select
          value={value[k]}
          onChange={(e) => {
            // Die Optionen stammen aus CHOICES[k]; der Server prüft ohnehin mit dem Schema.
            set(k, e.target.value as GameConfig[ChoiceKey]);
          }}
          options={options.map((o) => ({ value: o, label: tk(`config.${prefix}.${o}.label`) }))}
        />
      </Field>
    );
  };
  const toggle = (k: ToggleKey, hintKey?: string) => (
    <div className="sm:col-span-2">
      <Switch
        checked={value[k]}
        onCheckedChange={(v) => {
          set(k, v);
        }}
        label={tk(`config.${k}`)}
        hint={hintKey ? tk(hintKey) : undefined}
      />
    </div>
  );

  return (
    <div className="grid gap-7">
      <Group title={t('config.groups.flow')}>
        {num('rounds', 1, 30, t('config.roundsHint'))}
        {time('thinkingSeconds', t('config.thinkingHint'))}
        {choice('tieBreak')}
        <span aria-hidden className="hidden sm:block" />
        {toggle('autoEndThinking', 'config.autoEndThinkingHint')}
        {toggle('lockNotesAfterThinking', 'config.lockNotesHint')}
      </Group>
      <Group title={t('config.groups.bidding')}>
        {choice('openerRule')}
        {choice('maxBid')}
        {num('minBid', 1, 100, t('config.minBidHint'))}
        {num('bidIncrement', 1, 10, t('config.bidIncrementHint'))}
        {time('bidSeconds', t('config.bidSecondsHint'))}
        {choice('bidTimeoutBehavior')}
      </Group>
      <Group title={t('config.groups.proof')}>
        {num('maxStrikes', 1, 10, t('config.maxStrikesHint'))}
        <Field label={t('config.fuzzyThreshold')} hint={t('config.fuzzyHint')} error={err('fuzzyThreshold')}>
          <Input
            type="number"
            step="0.05"
            min={0.5}
            max={1}
            value={Number.isFinite(value.fuzzyThreshold) ? value.fuzzyThreshold : ''}
            onChange={(e) => {
              set('fuzzyThreshold', toNumber(e.target.value));
            }}
            className="lx-num"
          />
        </Field>
        {time('proofSeconds', t('config.proofSecondsHint'))}
        {choice('proofTimeoutBehavior')}
        {toggle('endProofAtTarget', 'config.endProofAtTargetHint')}
        {toggle('duplicateIsStrike', 'config.duplicateIsStrikeHint')}
        {toggle('showWrongAnswersPublicly', 'config.showWrongAnswersPubliclyHint')}
      </Group>
      <Group title={t('config.groups.scoring')}>
        {choice('successPoints')}
        {choice('failurePoints')}
      </Group>
      <Group title={t('config.groups.lists')}>
        {teams ? choice('listMode') : null}
        {toggle('showAnswerCount', 'config.showAnswerCountHint')}
      </Group>
      <Group title={t('config.groups.players')}>
        {teams ? choice('teamSelection') : null}
        {num('maxPlayers', 1, 64, t('config.maxPlayersHint'))}
        {teams ? toggle('allowLateJoin', 'config.allowLateJoinHint') : null}
      </Group>
    </div>
  );
}

/** Kurzfassung für Lobby und Listen, z. B. „Teams · 3 Runden · Überlegen 5 min · 3 Kreuze“. */
export function useConfigSummary(c: GameConfig): string {
  const { t } = useTranslation();
  const time =
    c.thinkingSeconds === null
      ? t('config.unlimited')
      : c.thinkingSeconds % 60 === 0
        ? t('config.summary.min', { n: c.thinkingSeconds / 60 })
        : t('config.seconds', { n: c.thinkingSeconds });
  return [
    t(`config.teamModes.${c.teamMode}.label`),
    t('config.summary.rounds', { count: c.rounds }),
    t('config.summary.thinking', { time }),
    t('config.summary.strikes', { count: c.maxStrikes }),
  ].join(' · ');
}
