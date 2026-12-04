import { QuestionSetFileSchema, type Question, type QuestionSetFile } from '@bidrix/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Button, Dialog, Field, Input, Select, Tabs, Textarea } from '../../ui/index.ts';
import { setsKey, type CsvPreview, type SetLanguage } from './data.ts';
import { FilePick, OkLine, ProblemList, type ProblemItem } from './ImportParts.tsx';
import { issueText, parseLooseJson, validateFile } from './validation.ts';

function serverProblems(err: unknown): ProblemItem[] | null {
  if (!(err instanceof ApiError) || !err.details?.length) return null;
  return err.details.map((d) => ({ where: d.path || '—', message: d.message }));
}

function useImported(onDone: () => void) {
  const navigate = useNavigate();
  const client = useQueryClient();
  return async (id: string) => {
    await client.invalidateQueries({ queryKey: setsKey });
    onDone();
    void navigate(`/app/sets/${id}`);
  };
}

function QuestionPreview({ questions }: { questions: Question[] }) {
  const { t } = useTranslation();
  const shown = questions.slice(0, 8);
  return (
    <ol className="grid gap-1 text-sm">
      {shown.map((q, i) => (
        <li key={q.id + String(i)} className="flex items-baseline gap-3">
          <span className="lx-num w-6 shrink-0 text-right font-mono text-xs text-faint">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate text-ink">{q.prompt}</span>
          <span className="lx-num shrink-0 text-xs text-muted">
            {t('setImport.answerCount', { count: q.answers.length })}
          </span>
        </li>
      ))}
      {questions.length > shown.length ? (
        <li className="pl-9 text-xs text-muted">
          {t('setImport.moreQuestions', { count: questions.length - shown.length })}
        </li>
      ) : null}
    </ol>
  );
}

type JsonState =
  | { kind: 'idle' }
  | { kind: 'parse'; message: string }
  | { kind: 'issues'; items: ProblemItem[] }
  | { kind: 'ok'; file: QuestionSetFile };

/** JSON einfügen oder hochladen → lokal mit QuestionSetFileSchema prüfen → Vorschau → als Entwurf importieren. */
export function JsonImportPanel({ label, onDone }: { label: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [state, setState] = useState<JsonState>({ kind: 'idle' });
  const imported = useImported(onDone);
  const run = useMutation({
    mutationFn: (file: QuestionSetFile) => api.post<{ id: string }>('/api/question-sets/import/json', file),
    onSuccess: ({ id }) => imported(id),
  });
  const change = (v: string) => {
    setText(v);
    setState({ kind: 'idle' });
    run.reset();
  };
  const check = (source = text) => {
    const parsed = parseLooseJson(source);
    if (!parsed.ok) {
      setState({ kind: 'parse', message: parsed.message });
      return;
    }
    const issues = validateFile(parsed.data);
    if (issues.length > 0) {
      setState({
        kind: 'issues',
        items: issues.map((i) => ({ where: i.path || '—', message: issueText(t, i) })),
      });
      return;
    }
    setState({ kind: 'ok', file: QuestionSetFileSchema.parse(parsed.data) });
  };
  const fromServer = serverProblems(run.error);
  return (
    <div className="grid gap-4">
      <Field label={label} hint={t('setImport.jsonHint')}>
        <Textarea
          value={text}
          onChange={(e) => {
            change(e.target.value);
          }}
          spellCheck={false}
          className="min-h-44 font-mono text-xs"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <FilePick
          accept=".json,application/json"
          label={t('setImport.chooseFile')}
          onText={(txt) => {
            change(txt);
            check(txt);
          }}
        />
        <Button
          size="sm"
          onClick={() => {
            check();
          }}
          disabled={!text.trim()}
        >
          {t('setImport.check')}
        </Button>
      </div>
      {state.kind === 'parse' ? (
        <ProblemList title={t('setImport.parseError')} items={[{ where: 'JSON', message: state.message }]} />
      ) : null}
      {state.kind === 'issues' ? (
        <ProblemList title={t('setImport.issues', { count: state.items.length })} items={state.items} />
      ) : null}
      {state.kind === 'ok' ? (
        <div className="grid gap-3 rounded-sm border border-line p-3">
          <OkLine>{t('setImport.valid')}</OkLine>
          <div className="grid gap-0.5">
            <p className="font-semibold text-ink">{state.file.title}</p>
            <p className="text-sm text-muted">
              {state.file.category} · {t(`lang.${state.file.language}`)} ·{' '}
              {t('setImport.questionCount', { count: state.file.questions.length })}
            </p>
          </div>
          <QuestionPreview questions={state.file.questions} />
        </div>
      ) : null}
      {fromServer ? (
        <ProblemList title={errorMessage(t, run.error)} items={fromServer} />
      ) : run.error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {errorMessage(t, run.error)}
        </p>
      ) : null}
      {state.kind === 'ok' ? (
        <div className="flex justify-end">
          <Button
            variant="primary"
            busy={run.isPending}
            onClick={() => {
              run.mutate(state.file);
            }}
          >
            {t('setImport.importDraft')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function CsvImportPanel({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState<SetLanguage>(i18n.language === 'en' ? 'en' : 'de');
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const imported = useImported(onDone);
  const load = useMutation({
    mutationFn: (src: string) => api.post<CsvPreview>('/api/question-sets/import/csv/preview', { text: src }),
    onSuccess: setPreview,
  });
  const run = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/api/question-sets/import/csv', {
        meta: { title: title.trim(), category: category.trim(), language },
        text,
      }),
    onSuccess: ({ id }) => imported(id),
  });
  const change = (v: string) => {
    setText(v);
    setPreview(null);
    load.reset();
    run.reset();
  };
  const ready =
    preview !== null &&
    preview.errors.length === 0 &&
    preview.questions.length > 0 &&
    title.trim() !== '' &&
    category.trim() !== '';
  const fromServer = serverProblems(run.error);
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem]">
        <Field label={t('sets.fields.title')}>
          <Input
            value={title}
            maxLength={120}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
          />
        </Field>
        <Field label={t('sets.fields.category')}>
          <Input
            value={category}
            maxLength={80}
            onChange={(e) => {
              setCategory(e.target.value);
            }}
          />
        </Field>
        <Field label={t('sets.fields.language')}>
          <Select
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value as SetLanguage);
            }}
            options={[
              { value: 'de', label: t('lang.de') },
              { value: 'en', label: t('lang.en') },
            ]}
          />
        </Field>
      </div>
      <Field
        label={t('setImport.csvLabel')}
        hint={
          <>
            {t('setImport.csvHint')}{' '}
            <code className="font-mono text-xs text-ink">
              prompt;category;answer;aliases;points;rank;hint;source;as_of
            </code>
          </>
        }
      >
        <Textarea
          value={text}
          onChange={(e) => {
            change(e.target.value);
          }}
          spellCheck={false}
          className="min-h-40 font-mono text-xs"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <FilePick
          accept=".csv,text/csv"
          label={t('setImport.chooseFile')}
          onText={(txt, name) => {
            change(txt);
            if (!title.trim()) setTitle(name.replace(/\.csv$/iu, '').slice(0, 120));
            load.mutate(txt);
          }}
        />
        <Button
          size="sm"
          busy={load.isPending}
          disabled={!text.trim()}
          onClick={() => {
            load.mutate(text);
          }}
        >
          {t('setImport.preview')}
        </Button>
      </div>
      {load.error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {errorMessage(t, load.error)}
        </p>
      ) : null}
      {preview && preview.errors.length > 0 ? (
        <ProblemList
          title={t('setImport.csvErrors', { count: preview.errors.length })}
          items={preview.errors.map((e) => ({
            where: t('setImport.line', { line: e.line }),
            message: e.message,
          }))}
        />
      ) : null}
      {preview && preview.questions.length > 0 ? (
        <div className="grid gap-3 rounded-sm border border-line p-3">
          {preview.errors.length === 0 ? <OkLine>{t('setImport.valid')}</OkLine> : null}
          <p className="text-sm text-muted">
            {t('setImport.questionCount', { count: preview.questions.length })}
          </p>
          <QuestionPreview questions={preview.questions} />
        </div>
      ) : null}
      {fromServer ? (
        <ProblemList title={errorMessage(t, run.error)} items={fromServer} />
      ) : run.error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {errorMessage(t, run.error)}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-3">
        {preview && !ready && preview.errors.length === 0 ? (
          <p className="text-sm text-muted">{t('setImport.csvNeedsMeta')}</p>
        ) : null}
        <Button
          variant="primary"
          disabled={!ready}
          busy={run.isPending}
          onClick={() => {
            run.mutate();
          }}
        >
          {t('setImport.importCsv')}
        </Button>
      </div>
    </div>
  );
}

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const done = () => {
    onOpenChange(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title={t('setImport.title')}
      description={t('setImport.body')}
      closeLabel={t('common.close')}
    >
      <Tabs
        label={t('setImport.formats')}
        items={[
          {
            value: 'json',
            label: 'JSON',
            content: <JsonImportPanel label={t('setImport.jsonLabel')} onDone={done} />,
          },
          { value: 'csv', label: 'CSV', content: <CsvImportPanel onDone={done} /> },
        ]}
      />
    </Dialog>
  );
}
