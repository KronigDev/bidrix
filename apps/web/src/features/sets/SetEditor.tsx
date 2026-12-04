import type { Question } from '@bidrix/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleAlert, CopyPlus, Plus, Save, Send, Settings2, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useBeforeUnload, useBlocker, useParams } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Button, ConfirmDialog, cx, IconButton, Skeleton, toast } from '../../ui/index.ts';
import { localId, setsKey, useSet, type SetDetail, type SetMeta } from './data.ts';
import { MetaForm, validateMeta } from './MetaForm.tsx';
import { QuestionEditor } from './QuestionEditor.tsx';
import { StatusBadge } from './SetBadges.tsx';
import { move, SortableList } from './Sortable.tsx';
import { issueText, validateQuestion, type Issue } from './validation.ts';

type Selection = 'meta' | number;
const MAX_QUESTIONS = 500;

function metaOf(s: SetDetail['set']): SetMeta {
  return {
    title: s.title,
    description: s.description,
    category: s.category,
    difficulty: s.difficulty,
    tags: s.tags,
    language: s.language,
    visibility: s.visibility,
  };
}

/** Leere Hinweise fallen beim Speichern weg; alles andere geht unverändert an den Server. */
function clean(q: Question): Question {
  return { ...q, hints: q.hints.map((h) => h.trim()).filter(Boolean) };
}

function blankQuestion(category: string): Question {
  return {
    id: localId('q'),
    prompt: '',
    category,
    description: null,
    hints: [],
    source: null,
    asOf: null,
    ordered: false,
    mediaRef: null,
    answers: [],
  };
}

const CONFLICT_KEYS = new Set(['duplicate', 'duplicateId', 'rankDuplicate']);

interface Snapshot {
  meta: SetMeta;
  questions: Question[];
  metaDirty: boolean;
  questionsDirty: boolean;
}

function EditorBody({ initial }: { initial: SetDetail }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const id = initial.set.id;
  const live = useSet(id).data?.set ?? initial.set;
  const [meta, setMeta] = useState<SetMeta>(() => metaOf(initial.set));
  const [questions, setQuestions] = useState<Question[]>(initial.questions);
  const [baseline, setBaseline] = useState(() => ({
    meta: JSON.stringify(metaOf(initial.set)),
    questions: JSON.stringify(initial.questions),
  }));
  const [selected, setSelected] = useState<Selection>(initial.questions.length > 0 ? 0 : 'meta');
  const [showErrors, setShowErrors] = useState(false);

  const cleaned = useMemo(() => questions.map(clean), [questions]);
  const qIssues = useMemo(() => cleaned.map(validateQuestion), [cleaned]);
  const metaIssues = useMemo(() => validateMeta(meta), [meta]);
  const metaDirty = JSON.stringify(meta) !== baseline.meta;
  const questionsDirty = JSON.stringify(questions) !== baseline.questions;
  const dirty = metaDirty || questionsDirty;

  const save = useMutation({
    mutationFn: async (s: Snapshot) => {
      if (s.metaDirty) await api.patch(`/api/question-sets/${id}`, s.meta);
      if (s.questionsDirty)
        await api.put(`/api/question-sets/${id}/questions`, { questions: s.questions.map(clean) });
    },
    onSuccess: async (_r, s) => {
      setBaseline({ meta: JSON.stringify(s.meta), questions: JSON.stringify(s.questions) });
      await client.invalidateQueries({ queryKey: setsKey });
    },
  });
  const publish = useMutation({
    mutationFn: () => api.post<{ version: number; created?: boolean }>(`/api/question-sets/${id}/publish`),
    onSuccess: async ({ version, created }) => {
      toast(
        created === false ? t('setDetail.unchanged', { version }) : t('setDetail.published', { version }),
        created === false ? 'info' : 'success',
      );
      await client.invalidateQueries({ queryKey: setsKey });
    },
  });

  /** Prüft alles lokal; bei Fehlern springt die Auswahl zum ersten Problem. Liefert true, wenn gespeichert. */
  const persist = async (): Promise<boolean> => {
    setShowErrors(true);
    const firstBad = qIssues.findIndex((l) => l.length > 0);
    const badCount = qIssues.filter((l) => l.length > 0).length + (metaIssues.size > 0 ? 1 : 0);
    if (badCount > 0) {
      setSelected(metaIssues.size > 0 ? 'meta' : firstBad);
      toast(t('setEditor.hasErrors', { count: badCount }), 'danger');
      return false;
    }
    if (!dirty) return true;
    try {
      await save.mutateAsync({ meta, questions, metaDirty, questionsDirty });
      return true;
    } catch (e) {
      toast(errorMessage(t, e), 'danger');
      return false;
    }
  };
  const onSave = async () => {
    const wasDirty = dirty;
    if ((await persist()) && wasDirty) toast(t('setEditor.saved'), 'success');
  };
  const onPublish = async () => {
    if (!(await persist())) return;
    try {
      await publish.mutateAsync();
    } catch (e) {
      toast(errorMessage(t, e), 'danger');
    }
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void onSave();
    }
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      onKey(e);
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
    };
  }, []);
  useBeforeUnload(
    useCallback(
      (e: BeforeUnloadEvent) => {
        if (dirty) e.preventDefault();
      },
      [dirty],
    ),
  );
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const leaving = useRef(false);

  const errorsFor = (list: Issue[]) => {
    const m = new Map<string, string>();
    if (!showErrors) return m;
    for (const i of list) if (!m.has(i.path)) m.set(i.path, issueText(t, i));
    return m;
  };
  const conflictsFor = (list: Issue[]) =>
    new Set(
      showErrors
        ? list.flatMap((i) => {
            const m = /^answers\.(\d+)\./u.exec(i.path);
            return m && CONFLICT_KEYS.has(i.key) ? [Number(m[1])] : [];
          })
        : [],
    );

  const updateQuestion = (i: number, q: Question) => {
    setQuestions((list) => list.map((x, j) => (j === i ? q : x)));
  };
  const addQuestion = () => {
    setQuestions((list) => [...list, blankQuestion(meta.category)]);
    setSelected(questions.length);
  };
  const duplicateQuestion = (i: number) => {
    const src = questions[i];
    if (!src) return;
    const copy: Question = {
      ...structuredClone(src),
      id: localId('q'),
      answers: src.answers.map((a) => ({ ...a, id: localId('a') })),
    };
    setQuestions((list) => [...list.slice(0, i + 1), copy, ...list.slice(i + 1)]);
    setSelected(i + 1);
  };
  const removeQuestion = (i: number) => {
    setQuestions((list) => list.filter((_, j) => j !== i));
    setSelected(questions.length > 1 ? Math.max(0, i - 1) : 'meta');
  };
  const moveQuestion = (from: number, to: number) => {
    setQuestions((list) => move(list, from, to));
    if (selected === from) setSelected(to);
    else if (typeof selected === 'number') {
      if (from < selected && to >= selected) setSelected(selected - 1);
      else if (from > selected && to <= selected) setSelected(selected + 1);
    }
  };

  const current = typeof selected === 'number' ? questions[selected] : undefined;
  const navItem = (active: boolean) =>
    cx(
      'flex min-w-0 flex-1 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition-colors duration-150',
      active ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:bg-surface-2/60 hover:text-ink',
    );
  const errIcon = (label: string) => (
    <CircleAlert role="img" aria-label={label} strokeWidth={1.5} className="size-4 shrink-0 text-danger" />
  );

  return (
    <div className="grid">
      <div className="z-20 border-b border-line bg-bg/95 backdrop-blur-sm md:sticky md:top-14">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Link
            to={`/app/sets/${id}`}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted hover:text-ink"
          >
            <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" />
            {t('setEditor.back')}
          </Link>
          <h1 className="min-w-0 flex-1 truncate font-semibold">{meta.title || t('setEditor.untitled')}</h1>
          <StatusBadge status={live.status} version={live.latestVersion} />
          <p className="text-sm" aria-live="polite">
            {dirty ? (
              <span className="lx-state-pending rounded-sm border border-line-strong px-2 py-0.5 text-ink">
                {t('setEditor.unsaved')}
              </span>
            ) : live.hasUnpublishedChanges ? (
              <span className="text-muted">{t('setEditor.savedUnpublished')}</span>
            ) : (
              <span className="text-muted">{t('setEditor.upToDate')}</span>
            )}
          </p>
          <div className="flex gap-2">
            <Button
              icon={<Save strokeWidth={1.5} />}
              busy={save.isPending && !publish.isPending}
              onClick={() => void onSave()}
            >
              {t('setEditor.save')}
            </Button>
            <Button
              variant="primary"
              icon={<Send strokeWidth={1.5} />}
              busy={publish.isPending}
              disabled={
                questions.length === 0 ||
                (!dirty && !live.hasUnpublishedChanges && live.status === 'published')
              }
              onClick={() => void onPublish()}
            >
              {t('setDetail.publish')}
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 pb-16 pt-6 sm:px-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <nav aria-label={t('setEditor.nav')} className="grid content-start gap-3 lg:sticky lg:top-36">
          <button
            type="button"
            aria-current={selected === 'meta' ? 'true' : undefined}
            onClick={() => {
              setSelected('meta');
            }}
            className={navItem(selected === 'meta')}
          >
            <Settings2 aria-hidden strokeWidth={1.5} className="size-4 shrink-0" />
            <span className="flex-1">{t('setEditor.meta')}</span>
            {showErrors && metaIssues.size > 0 ? errIcon(t('setEditor.hasErrorsShort')) : null}
          </button>
          <div className="grid gap-1">
            <p className="flex items-baseline justify-between px-2 text-xs font-medium text-muted">
              {t('setDetail.questions')}
              <span className="lx-num font-mono">
                {questions.length}/{MAX_QUESTIONS}
              </span>
            </p>
            {questions.length > 0 ? (
              <div className="max-h-[60vh] overflow-auto lg:max-h-[calc(100dvh-16rem)]">
                <SortableList
                  items={questions}
                  label={t('setDetail.questions')}
                  onMove={moveQuestion}
                  className="grid gap-0.5"
                  render={(q, i, handle) => (
                    <div className="flex items-center gap-0.5">
                      {handle(t('setEditor.q.move', { n: i + 1 }))}
                      <button
                        type="button"
                        aria-current={selected === i ? 'true' : undefined}
                        onClick={() => {
                          setSelected(i);
                        }}
                        className={navItem(selected === i)}
                      >
                        <span className="lx-num w-6 shrink-0 font-mono text-xs text-faint">{i + 1}</span>
                        <span
                          className={cx('min-w-0 flex-1 truncate', !q.prompt.trim() && 'italic text-faint')}
                        >
                          {q.prompt.trim() || t('setEditor.q.noPrompt')}
                        </span>
                        {showErrors && (qIssues[i]?.length ?? 0) > 0 ? (
                          errIcon(t('setEditor.hasErrorsShort'))
                        ) : (
                          <span className="lx-num shrink-0 font-mono text-xs text-faint">
                            {q.answers.length}
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                />
              </div>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              icon={<Plus strokeWidth={1.5} />}
              className="justify-self-start"
              disabled={questions.length >= MAX_QUESTIONS}
              onClick={addQuestion}
            >
              {t('setEditor.addQuestion')}
            </Button>
          </div>
        </nav>

        <div className="min-w-0">
          {current !== undefined && typeof selected === 'number' ? (
            <div className="grid gap-4">
              <div className="flex justify-end gap-1">
                <IconButton
                  label={t('setEditor.q.duplicate')}
                  icon={<CopyPlus strokeWidth={1.5} />}
                  size="sm"
                  disabled={questions.length >= MAX_QUESTIONS}
                  onClick={() => {
                    duplicateQuestion(selected);
                  }}
                />
                <ConfirmDialog
                  trigger={
                    <IconButton
                      label={t('setEditor.q.remove')}
                      icon={<Trash2 strokeWidth={1.5} />}
                      size="sm"
                      tone="danger"
                    />
                  }
                  title={t('setEditor.q.removeTitle', { n: selected + 1 })}
                  body={t('setEditor.q.removeBody')}
                  confirmLabel={t('common.delete')}
                  cancelLabel={t('common.cancel')}
                  tone="danger"
                  onConfirm={() => {
                    removeQuestion(selected);
                  }}
                />
              </div>
              <QuestionEditor
                key={current.id}
                question={current}
                number={selected + 1}
                onChange={(q) => {
                  updateQuestion(selected, q);
                }}
                errors={errorsFor(qIssues[selected] ?? [])}
                conflicts={conflictsFor(qIssues[selected] ?? [])}
              />
            </div>
          ) : (
            <MetaForm
              meta={meta}
              onChange={setMeta}
              errors={showErrors ? metaIssues : undefined}
              empty={questions.length === 0}
              onAddQuestion={addQuestion}
            />
          )}
        </div>
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && !leaving.current) blocker.reset?.();
          leaving.current = false;
        }}
        title={t('setEditor.leaveTitle')}
        body={t('setEditor.leaveBody')}
        confirmLabel={t('setEditor.leave')}
        cancelLabel={t('setEditor.stay')}
        tone="danger"
        onConfirm={() => {
          leaving.current = true;
          blocker.proceed?.();
        }}
      />
    </div>
  );
}

export function SetEditor() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const q = useSet(id);
  if (q.isPending)
    return (
      <div className="mx-auto grid max-w-7xl gap-4 px-4 pt-8 sm:px-6" aria-busy>
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="h-10" />
        <Skeleton className="h-80" />
      </div>
    );
  if (q.error || !q.data.set.canEdit)
    return (
      <div className="mx-auto grid max-w-3xl gap-4 px-4 pt-8 sm:px-6">
        <p role="alert" className="font-medium text-danger">
          {q.error ? errorMessage(t, q.error) : t('errors.FORBIDDEN')}
        </p>
        <Link to="/app/sets" className="text-sm font-medium text-accent-ink underline">
          {t('setDetail.back')}
        </Link>
      </div>
    );
  return <EditorBody key={id} initial={q.data} />;
}
