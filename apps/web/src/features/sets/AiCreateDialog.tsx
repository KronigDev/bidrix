import { Copy, KeyRound } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button, cx, Dialog, Field, Input, Select, Tabs, Textarea, toast } from '../../ui/index.ts';
import { buildAiPrompt, type PromptLang, type PromptMode } from './aiPrompt.ts';
import { JsonImportPanel } from './ImportDialog.tsx';

const clamp = (v: number, min: number, max: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

function ModePicker({ value, onChange }: { value: PromptMode; onChange: (m: PromptMode) => void }) {
  const { t } = useTranslation();
  const name = useId();
  const options: { value: PromptMode; title: string; body: string }[] = [
    { value: 'json', title: t('setAi.modeJson'), body: t('setAi.modeJsonBody') },
    { value: 'api', title: t('setAi.modeApi'), body: t('setAi.modeApiBody') },
  ];
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-[0.8125rem] font-medium text-ink">{t('setAi.mode')}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              'lx-plate flex cursor-pointer items-start gap-3 p-3 transition-[border-color] duration-150 hover:border-line-strong',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--lx-focus)',
              value === o.value && 'border-accent hover:border-accent',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => {
                onChange(o.value);
              }}
              className="mt-0.5 size-4 shrink-0 accent-(--lx-accent) focus-visible:outline-none"
            />
            <span className="grid gap-0.5">
              <span className="text-sm font-medium text-ink">{o.title}</span>
              <span className="text-[0.8125rem] text-muted">{o.body}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface PromptParams {
  topic: string;
  lang: PromptLang;
  questions: string;
  answers: string;
  mode: PromptMode;
}

/** Parameter leben im Dialog, damit sie beim Wechsel zwischen den Schritten erhalten bleiben. */
function PromptPanel({ params, onChange }: { params: PromptParams; onChange: (p: PromptParams) => void }) {
  const { t } = useTranslation();
  const { topic, lang, questions, answers, mode } = params;
  const set = (patch: Partial<PromptParams>) => {
    onChange({ ...params, ...patch });
  };
  const area = useRef<HTMLTextAreaElement>(null);
  const prompt = useMemo(
    () =>
      buildAiPrompt({
        lang,
        topic,
        questionCount: clamp(Number(questions), 1, 100, 10),
        answersPerQuestion: clamp(Number(answers), 1, 200, 10),
        mode,
        origin: window.location.origin,
      }),
    [lang, topic, questions, answers, mode],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      toast(t('setAi.copied'), 'success');
    } catch {
      area.current?.select();
      toast(t('setAi.copyFailed'), 'info');
    }
  };
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <Field label={t('setAi.topic')} hint={t('setAi.topicHint')}>
          <Input
            value={topic}
            maxLength={200}
            onChange={(e) => {
              set({ topic: e.target.value });
            }}
          />
        </Field>
        <Field label={t('setAi.language')}>
          <Select
            value={lang}
            onChange={(e) => {
              set({ lang: e.target.value as PromptLang });
            }}
            options={[
              { value: 'de', label: t('lang.de') },
              { value: 'en', label: t('lang.en') },
            ]}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('setAi.questionCount')}>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={questions}
            onChange={(e) => {
              set({ questions: e.target.value });
            }}
            className="lx-num"
          />
        </Field>
        <Field label={t('setAi.answersPerQuestion')}>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            value={answers}
            onChange={(e) => {
              set({ answers: e.target.value });
            }}
            className="lx-num"
          />
        </Field>
      </div>
      <ModePicker
        value={mode}
        onChange={(m) => {
          set({ mode: m });
        }}
      />
      {mode === 'api' ? (
        <p className="flex gap-2.5 rounded-sm bg-surface-2 p-3 text-[0.8125rem] text-muted">
          <KeyRound aria-hidden strokeWidth={1.5} className="mt-0.5 size-4 shrink-0 text-ink" />
          <span>
            <Trans
              i18nKey="setAi.tokenNote"
              components={{
                code: <code className="font-mono text-ink" />,
                settings: <Link to="/app/settings" className="font-medium text-accent-ink underline" />,
              }}
            />
          </span>
        </p>
      ) : null}
      <Field label={t('setAi.prompt')} hint={t('setAi.promptHint')}>
        <Textarea
          ref={area}
          readOnly
          value={prompt}
          className="min-h-56 font-mono text-xs"
          spellCheck={false}
        />
      </Field>
      <div className="flex justify-end">
        <Button variant="primary" icon={<Copy strokeWidth={1.5} />} onClick={() => void copy()}>
          {t('setAi.copy')}
        </Button>
      </div>
    </div>
  );
}

/** „Mit KI erstellen“: Prompt erzeugen und kopieren, Ergebnis einfügen und prüfen. Bidrix ruft keine KI auf. */
export function AiCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useState<PromptParams>(() => ({
    topic: '',
    lang: i18n.language === 'en' ? 'en' : 'de',
    questions: '10',
    answers: '10',
    mode: 'json',
  }));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={t('setAi.title')}
      description={t('setAi.body')}
      closeLabel={t('common.close')}
    >
      <Tabs
        label={t('setAi.steps')}
        items={[
          {
            value: 'prompt',
            label: t('setAi.stepPrompt'),
            content: <PromptPanel params={params} onChange={setParams} />,
          },
          {
            value: 'import',
            label: t('setAi.stepImport'),
            content: (
              <JsonImportPanel
                label={t('setAi.resultLabel')}
                onDone={() => {
                  onOpenChange(false);
                }}
              />
            ),
          },
        ]}
      />
    </Dialog>
  );
}
