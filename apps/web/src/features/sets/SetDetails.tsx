import type { Question } from '@bidrix/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  Copy,
  FileDown,
  ListOrdered,
  Pencil,
  Send,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import { Badge, Button, buttonClass, ConfirmDialog, EmptyState, Skeleton, toast } from '../../ui/index.ts';
import { exportHref, formatDate, setKey, setsKey, useSet, type SetDetail } from './data.ts';
import { StatusBadge, VisibilityLabel } from './SetBadges.tsx';

function QuestionRow({ q, n }: { q: Question; n: number }) {
  const { t } = useTranslation();
  return (
    <li className="border-b border-line last:border-b-0">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-3 hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden
            strokeWidth={1.5}
            className="size-4 shrink-0 text-faint transition-transform duration-150 group-open:rotate-90"
          />
          <span className="lx-num w-7 shrink-0 font-mono text-xs text-faint">{n}</span>
          <span className="min-w-0 flex-1 font-medium text-ink">{q.prompt}</span>
          {q.ordered ? (
            <Badge icon={<ListOrdered strokeWidth={1.5} aria-hidden />}>{t('setDetail.ordered')}</Badge>
          ) : null}
          <span className="lx-num hidden shrink-0 text-sm text-muted sm:inline">
            {t('setImport.answerCount', { count: q.answers.length })}
          </span>
        </summary>
        <div className="grid gap-3 px-3 pb-4 pl-[4.25rem]">
          {q.description ? <p className="text-sm text-muted">{q.description}</p> : null}
          <ol className="flex flex-wrap gap-1.5">
            {q.answers.map((a, i) => (
              <li key={a.id} className="lx-plate flex items-center gap-2 px-2.5 py-1 text-sm">
                {q.ordered ? (
                  <span className="lx-num font-mono text-xs text-accent-ink">{a.rank ?? i + 1}</span>
                ) : null}
                <span className="text-ink">{a.text}</span>
                {a.aliases.length > 0 ? (
                  <span className="text-xs text-faint">{a.aliases.join(' · ')}</span>
                ) : null}
                {a.points !== null ? (
                  <span className="lx-num font-mono text-xs text-muted">
                    {t('setDetail.points', { count: a.points })}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
            <div className="flex gap-1.5">
              <dt>{t('setEditor.q.category')}:</dt>
              <dd className="text-ink">{q.category}</dd>
            </div>
            {q.source ? (
              <div className="flex gap-1.5">
                <dt>{t('setEditor.q.source')}:</dt>
                <dd className="text-ink">{q.source}</dd>
              </div>
            ) : null}
            {q.asOf ? (
              <div className="flex gap-1.5">
                <dt>{t('setEditor.q.asOf')}:</dt>
                <dd className="lx-num text-ink">{q.asOf}</dd>
              </div>
            ) : null}
            {q.hints.length > 0 ? (
              <div className="flex gap-1.5">
                <dt>{t('setEditor.q.hints')}:</dt>
                <dd className="text-ink">{q.hints.join(' · ')}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </details>
    </li>
  );
}

function Actions({ data }: { data: SetDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { set } = data;
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: setsKey });
  };
  const fail = (e: unknown) => toast(errorMessage(t, e), 'danger');
  const publish = useMutation({
    mutationFn: () =>
      api.post<{ version: number; created?: boolean }>(`/api/question-sets/${set.id}/publish`),
    onSuccess: async ({ version, created }) => {
      toast(
        created === false ? t('setDetail.unchanged', { version }) : t('setDetail.published', { version }),
        created === false ? 'info' : 'success',
      );
      await refresh();
    },
    onError: fail,
  });
  const duplicate = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/api/question-sets/${set.id}/duplicate`),
    onSuccess: async ({ id }) => {
      toast(t('setDetail.duplicated'), 'success');
      await refresh();
      void navigate(`/app/sets/${id}`);
    },
    onError: fail,
  });
  const archive = async () => {
    try {
      await api.post(`/api/question-sets/${set.id}/archive`);
      toast(t('setDetail.archived'), 'success');
      await refresh();
    } catch (e) {
      fail(e);
    }
  };
  const remove = async () => {
    try {
      await api.del(`/api/question-sets/${set.id}`);
      toast(t('setDetail.deleted'), 'success');
      await navigate('/app/sets');
      client.removeQueries({ queryKey: setKey(set.id) });
      await client.invalidateQueries({ queryKey: setsKey, exact: true });
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {set.canEdit ? (
        <>
          <Link to={`/app/sets/${set.id}/edit`} className={buttonClass('primary', 'md')}>
            <Pencil aria-hidden strokeWidth={1.5} className="size-[1.1em]" />
            {t('setDetail.edit')}
          </Link>
          <Button
            icon={<Send strokeWidth={1.5} />}
            busy={publish.isPending}
            disabled={
              data.questions.length === 0 || (!set.hasUnpublishedChanges && set.status === 'published')
            }
            onClick={() => {
              publish.mutate();
            }}
          >
            {t('setDetail.publish')}
          </Button>
        </>
      ) : null}
      <Button
        variant="ghost"
        icon={<Copy strokeWidth={1.5} />}
        busy={duplicate.isPending}
        onClick={() => {
          duplicate.mutate();
        }}
      >
        {t('setDetail.duplicate')}
      </Button>
      <span role="group" aria-label={t('setDetail.export')} className="flex items-center gap-1">
        <FileDown aria-hidden strokeWidth={1.5} className="ml-2 size-4 text-muted" />
        <a
          href={exportHref(set.id, 'json')}
          download
          aria-label={t('setDetail.exportJson')}
          className={buttonClass('ghost', 'md')}
        >
          JSON
        </a>
        <a
          href={exportHref(set.id, 'csv')}
          download
          aria-label={t('setDetail.exportCsv')}
          className={buttonClass('ghost', 'md')}
        >
          CSV
        </a>
      </span>
      {set.canEdit ? (
        <span className="ml-auto flex gap-2">
          {set.status !== 'archived' ? (
            <ConfirmDialog
              trigger={
                <Button variant="ghost" icon={<Archive strokeWidth={1.5} />}>
                  {t('setDetail.archive')}
                </Button>
              }
              title={t('setDetail.archiveTitle')}
              body={t('setDetail.archiveBody')}
              confirmLabel={t('setDetail.archive')}
              cancelLabel={t('common.cancel')}
              onConfirm={archive}
            />
          ) : null}
          <ConfirmDialog
            trigger={
              <Button variant="ghost" icon={<Trash2 strokeWidth={1.5} />} className="hover:text-danger">
                {t('common.delete')}
              </Button>
            }
            title={t('setDetail.deleteTitle', { title: set.title })}
            body={t('setDetail.deleteBody')}
            confirmLabel={t('common.delete')}
            cancelLabel={t('common.cancel')}
            tone="danger"
            onConfirm={remove}
          />
        </span>
      ) : null}
    </div>
  );
}

export function SetDetails() {
  const { t, i18n } = useTranslation();
  const { id = '' } = useParams();
  const q = useSet(id);
  const back = (
    <Link
      to="/app/sets"
      className="inline-flex items-center gap-1.5 justify-self-start rounded-sm text-sm text-muted hover:text-ink"
    >
      <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" />
      {t('setDetail.back')}
    </Link>
  );
  if (q.isPending)
    return (
      <div className="mx-auto grid max-w-5xl gap-4 px-4 pt-8 sm:px-6" aria-busy>
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-40" />
      </div>
    );
  if (q.error)
    return (
      <div className="mx-auto grid max-w-5xl gap-4 px-4 pt-8 sm:px-6">
        {back}
        <p role="alert" className="font-medium text-danger">
          {errorMessage(t, q.error)}
        </p>
      </div>
    );
  const { set, questions } = q.data;
  const facts = [
    set.category,
    t(`sets.difficulty.${set.difficulty}`),
    t(`lang.${set.language}`),
    t('setImport.questionCount', { count: questions.length }),
    t('setDetail.updated', { date: formatDate(set.updatedAt, i18n.language) }),
  ];
  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 pb-16 pt-8 sm:px-6">
      {back}
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={set.status} version={set.latestVersion} />
          <VisibilityLabel visibility={set.visibility} />
        </div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">{set.title}</h1>
        <p className="text-sm text-muted">{facts.join(' · ')}</p>
        {set.description ? <p className="max-w-prose text-ink">{set.description}</p> : null}
        {set.tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label={t('sets.fields.tags')}>
            {set.tags.map((tag) => (
              <li key={tag}>
                <Badge>{tag}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      {set.canEdit && set.hasUnpublishedChanges ? (
        <p className="lx-state-pending rounded-sm border border-line-strong px-3 py-2 text-sm text-ink">
          {set.latestVersion === null
            ? t('setDetail.unpublishedNever')
            : t('setDetail.unpublished', { version: set.latestVersion })}
        </p>
      ) : null}
      <Actions data={q.data} />
      <section className="grid gap-3" aria-labelledby="set-questions">
        <h2 id="set-questions" className="text-lg font-semibold">
          {t('setDetail.questions')}
        </h2>
        {questions.length === 0 ? (
          <EmptyState
            title={t('setDetail.noQuestions')}
            body={set.canEdit ? t('setDetail.noQuestionsBody') : undefined}
          />
        ) : (
          <ol className="rounded-md border border-line bg-surface">
            {questions.map((question, i) => (
              <QuestionRow key={question.id} q={question} n={i + 1} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
