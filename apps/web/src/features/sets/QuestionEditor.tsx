import { MIN_ANSWERS_FOR_BIDDING, THINKING_SECONDS, type Question } from '@bidrix/shared';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, Field, IconButton, Input, Select, Switch, Textarea } from '../../ui/index.ts';
import { AnswerRows } from './AnswerRows.tsx';

type Seconds = number | null | undefined;

/** Zeit je Frage: Raumeinstellung übernehmen (undefined), ohne Limit (null) oder eigene Sekunden. */
function TimeField({
  label,
  value,
  onChange,
  range,
  fallback,
  error,
}: {
  label: string;
  value: Seconds;
  onChange: (v: Seconds) => void;
  range: { min: number; max: number };
  fallback: number;
  error?: string;
}) {
  const { t } = useTranslation();
  const mode = value === undefined ? 'inherit' : value === null ? 'none' : 'custom';
  return (
    <div className="grid gap-1.5">
      <Field label={label} error={error}>
        <Select
          value={mode}
          onChange={(e) => {
            const m = e.target.value;
            onChange(m === 'inherit' ? undefined : m === 'none' ? null : fallback);
          }}
          options={[
            { value: 'inherit', label: t('setEditor.time.inherit') },
            { value: 'none', label: t('setEditor.time.none') },
            { value: 'custom', label: t('setEditor.time.custom') },
          ]}
        />
      </Field>
      {typeof value === 'number' ? (
        <div className="flex items-center gap-2">
          <Input
            type="number"
            inputMode="numeric"
            min={range.min}
            max={range.max}
            value={Number.isNaN(value) ? '' : value}
            onChange={(e) => {
              onChange(e.target.value === '' ? Number.NaN : Number(e.target.value));
            }}
            aria-label={t('setEditor.time.seconds', { label })}
            aria-invalid={error ? true : undefined}
            className="lx-num w-24"
          />
          <span className="text-sm text-muted">
            {t('setEditor.time.range', { min: range.min, max: range.max })}
          </span>
        </div>
      ) : null}
    </div>
  );
}

const orNull = (v: string): string | null => (v === '' ? null : v);

export function QuestionEditor({
  question: q,
  number,
  onChange,
  errors,
  conflicts,
}: {
  question: Question;
  number: number;
  onChange: (q: Question) => void;
  errors: Map<string, string>;
  conflicts: Set<number>;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<Question>) => {
    onChange({ ...q, ...patch });
  };
  const setTime = (key: 'thinkingSeconds', v: Seconds) => {
    const { [key]: _drop, ...rest } = q;
    onChange(v === undefined ? rest : { ...rest, [key]: v });
  };
  const toggleOrdered = (ordered: boolean) => {
    const noRanks = q.answers.every((a) => a.rank === null);
    set({
      ordered,
      answers: ordered && noRanks ? q.answers.map((a, i) => ({ ...a, rank: i + 1 })) : q.answers,
    });
  };
  const e = (path: string) => errors.get(path);
  const hintErr = q.hints.map((_, i) => e(`hints.${String(i)}`)).find(Boolean) ?? e('hints');

  return (
    <div className="grid gap-6">
      <h2 className="text-lg font-semibold">{t('setEditor.q.heading', { n: number })}</h2>
      <div className="grid gap-4">
        <Field label={t('setEditor.q.prompt')} error={e('prompt')}>
          <Textarea
            value={q.prompt}
            maxLength={500}
            onChange={(ev) => {
              set({ prompt: ev.target.value });
            }}
            // Wächst mit dem Text (Chromium/WebKit); sonst bliebe die Frage am Telefon mitten in der Zeile abgeschnitten.
            className="max-h-64 min-h-16 text-base [field-sizing:content]"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('setEditor.q.category')} error={e('category')}>
            <Input
              value={q.category}
              maxLength={80}
              onChange={(ev) => {
                set({ category: ev.target.value });
              }}
            />
          </Field>
          <Field label={t('setEditor.q.source')} hint={t('setEditor.q.sourceHint')} error={e('source')}>
            <Input
              value={q.source ?? ''}
              maxLength={500}
              onChange={(ev) => {
                set({ source: orNull(ev.target.value) });
              }}
            />
          </Field>
        </div>
        <Field label={t('setEditor.q.description')} hint={t('common.optional')} error={e('description')}>
          <Textarea
            value={q.description ?? ''}
            maxLength={1000}
            onChange={(ev) => {
              set({ description: orNull(ev.target.value) });
            }}
            className="max-h-64 min-h-16 [field-sizing:content]"
          />
        </Field>
      </div>

      <section className="grid gap-3" aria-labelledby="answers-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 id="answers-heading" className="font-semibold">
            {t('setEditor.a.heading')}{' '}
            <span className="lx-num font-mono text-sm font-normal text-muted">{q.answers.length}</span>
          </h3>
          <div className="w-full sm:w-auto sm:min-w-72">
            <Switch
              checked={q.ordered}
              onCheckedChange={toggleOrdered}
              label={t('setEditor.q.ordered')}
              hint={t('setEditor.q.orderedHint')}
            />
          </div>
        </div>
        {q.answers.length < MIN_ANSWERS_FOR_BIDDING ? (
          <p className="text-[0.8125rem] text-warning">
            {t('setEditor.a.fewAnswers', { min: MIN_ANSWERS_FOR_BIDDING })}
          </p>
        ) : null}
        {e('answers') ? (
          <p role="alert" className="text-[0.8125rem] font-medium text-danger">
            {e('answers')}
          </p>
        ) : null}
        <AnswerRows
          answers={q.answers}
          ordered={q.ordered}
          onChange={(answers) => {
            set({ answers });
          }}
          errors={errors}
          conflicts={conflicts}
        />
      </section>

      <section className="grid gap-4 border-t border-line pt-5" aria-labelledby="details-heading">
        <h3 id="details-heading" className="font-semibold">
          {t('setEditor.q.more')}
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <TimeField
            label={t('setEditor.q.thinking')}
            value={q.thinkingSeconds}
            onChange={(v) => {
              setTime('thinkingSeconds', v);
            }}
            range={THINKING_SECONDS}
            fallback={60}
            error={e('thinkingSeconds')}
          />
          <Field label={t('setEditor.q.asOf')} hint={t('setEditor.q.asOfHint')} error={e('asOf')}>
            <Input
              type="date"
              value={q.asOf ?? ''}
              onChange={(ev) => {
                set({ asOf: orNull(ev.target.value) });
              }}
              className="lx-num"
            />
          </Field>
          <Field label={t('setEditor.q.media')} hint={t('setEditor.q.mediaHint')} error={e('mediaRef')}>
            <Input
              value={q.mediaRef ?? ''}
              maxLength={500}
              onChange={(ev) => {
                set({ mediaRef: orNull(ev.target.value) });
              }}
            />
          </Field>
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[0.8125rem] font-medium text-ink">
            {t('setEditor.q.hints')}{' '}
            <span className="font-normal text-muted">{t('setEditor.q.hintsHint')}</span>
          </legend>
          {q.hints.map((h, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input
                value={h}
                maxLength={300}
                onChange={(ev) => {
                  set({ hints: q.hints.map((x, j) => (j === i ? ev.target.value : x)) });
                }}
                aria-label={t('setEditor.q.hint', { n: i + 1 })}
                aria-invalid={e(`hints.${String(i)}`) ? true : undefined}
              />
              <IconButton
                label={t('setEditor.q.removeHint', { n: i + 1 })}
                icon={<X strokeWidth={1.5} />}
                tone="danger"
                onClick={() => {
                  set({ hints: q.hints.filter((_, j) => j !== i) });
                }}
              />
            </div>
          ))}
          {hintErr ? <p className="text-[0.8125rem] font-medium text-danger">{hintErr}</p> : null}
          {q.hints.length < 5 ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus strokeWidth={1.5} />}
              className="justify-self-start"
              onClick={() => {
                set({ hints: [...q.hints, ''] });
              }}
            >
              {t('setEditor.q.addHint')}
            </Button>
          ) : null}
        </fieldset>
      </section>
    </div>
  );
}
