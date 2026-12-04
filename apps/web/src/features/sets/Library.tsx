import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileUp, ListPlus, Plus, Search, Sparkles } from 'lucide-react';
import { useMemo, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { errorMessage } from '../../lib/errors.ts';
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  inputClass,
  Select,
  Skeleton,
  cx,
} from '../../ui/index.ts';
import { AiCreateDialog } from './AiCreateDialog.tsx';
import { formatDate, setsKey, useSets, type SetListItem, type SetMeta, type SetStatus } from './data.ts';
import { ImportDialog } from './ImportDialog.tsx';
import { StatusBadge, VisibilityLabel } from './SetBadges.tsx';

type StatusFilter = 'active' | 'all' | SetStatus;

function matches(s: SetListItem, q: string, status: StatusFilter, category: string): boolean {
  if (status === 'active' && s.status === 'archived') return false;
  if (status !== 'active' && status !== 'all' && s.status !== status) return false;
  if (category && s.category !== category) return false;
  if (!q) return true;
  const hay = [s.title, s.description, s.category, ...s.tags].join(' ').toLocaleLowerCase();
  return q
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

function NewSetDialog() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState<SetMeta['language']>(i18n.language === 'en' ? 'en' : 'de');
  const [touched, setTouched] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/api/question-sets', {
        title: title.trim(),
        category: category.trim(),
        language,
      }),
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({ queryKey: setsKey });
      setOpen(false);
      void navigate(`/app/sets/${id}/edit`);
    },
  });
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    setTouched(true);
    if (title.trim() && category.trim()) create.mutate();
  };
  const required = t('setIssues.required');
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" icon={<Plus strokeWidth={1.5} />}>
          {t('sets.new')}
        </Button>
      }
      title={t('sets.newTitle')}
      description={t('sets.newBody')}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <Field label={t('sets.fields.title')} error={touched && !title.trim() ? required : undefined}>
          <Input
            value={title}
            maxLength={120}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            autoFocus
          />
        </Field>
        <Field
          label={t('sets.fields.category')}
          hint={t('sets.fields.categoryHint')}
          error={touched && !category.trim() ? required : undefined}
        >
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
              setLanguage(e.target.value as SetMeta['language']);
            }}
            options={[
              { value: 'de', label: t('lang.de') },
              { value: 'en', label: t('lang.en') },
            ]}
          />
        </Field>
        {create.error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {errorMessage(t, create.error)}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" busy={create.isPending}>
            {t('sets.createAndEdit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SetsTable({ sets, lang }: { sets: SetListItem[]; lang: string }) {
  const { t } = useTranslation();
  const th = 'h-9 px-3 text-left text-xs font-medium text-muted';
  return (
    <div className="relative overflow-x-auto rounded-md border border-line bg-surface">
      <table className="w-full min-w-[46rem] border-collapse text-sm">
        <caption className="sr-only">{t('sets.tableCaption')}</caption>
        <thead className="border-b border-line">
          <tr>
            <th scope="col" className={th}>
              {t('sets.col.title')}
            </th>
            <th scope="col" className={th}>
              {t('sets.col.category')}
            </th>
            <th scope="col" className={cx(th, 'text-right')}>
              {t('sets.col.questions')}
            </th>
            <th scope="col" className={th}>
              {t('sets.col.status')}
            </th>
            <th scope="col" className={th}>
              {t('sets.col.visibility')}
            </th>
            <th scope="col" className={cx(th, 'text-right')}>
              {t('sets.col.updated')}
            </th>
          </tr>
        </thead>
        <tbody>
          {sets.map((s) => (
            <tr key={s.id} className="border-b border-line last:border-b-0 hover:bg-surface-2/60">
              <td className="max-w-[22rem] px-3 py-2.5">
                <Link
                  to={`/app/sets/${s.id}`}
                  className="block truncate font-medium text-ink underline-offset-4 hover:underline"
                >
                  {s.title}
                </Link>
                {s.owner && !s.canEdit ? (
                  <span className="text-xs text-faint">{t('sets.by', { name: s.owner })}</span>
                ) : null}
              </td>
              <td className="px-3 py-2.5 text-muted">{s.category}</td>
              <td className="lx-num px-3 py-2.5 text-right font-mono">{s.questionCount}</td>
              <td className="px-3 py-2.5">
                <StatusBadge status={s.status} version={s.latestVersion} />
              </td>
              <td className="px-3 py-2.5">
                <VisibilityLabel visibility={s.visibility} />
              </td>
              <td className="lx-num px-3 py-2.5 text-right text-muted">{formatDate(s.updatedAt, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Library() {
  const { t, i18n } = useTranslation();
  const sets = useSets();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('active');
  const [category, setCategory] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const all = useMemo(() => sets.data ?? [], [sets.data]);
  const categories = useMemo(
    () => [...new Set(all.map((s) => s.category))].sort((a, b) => a.localeCompare(b)),
    [all],
  );
  const visible = all.filter((s) => matches(s, q.trim(), status, category));
  const reset = () => {
    setQ('');
    setStatus('all');
    setCategory('');
  };

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 pb-16 pt-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="font-display text-2xl font-semibold tracking-tight">{t('sets.title')}</h1>
          <p className="text-sm text-muted">{t('sets.lead')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<Sparkles strokeWidth={1.5} />}
            onClick={() => {
              setAiOpen(true);
            }}
          >
            {t('setAi.open')}
          </Button>
          <Button
            icon={<FileUp strokeWidth={1.5} />}
            onClick={() => {
              setImportOpen(true);
            }}
          >
            {t('setImport.open')}
          </Button>
          <NewSetDialog />
        </div>
      </div>

      <div role="search" className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search
            aria-hidden
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
            aria-label={t('sets.search')}
            placeholder={t('sets.searchPlaceholder')}
            className={cx(inputClass, 'h-10 pl-9')}
          />
        </div>
        <Select
          aria-label={t('sets.filterStatus')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as StatusFilter);
          }}
          className="w-44"
          options={[
            { value: 'active', label: t('sets.filter.active') },
            { value: 'draft', label: t('sets.status.draft') },
            { value: 'published', label: t('sets.status.published') },
            { value: 'archived', label: t('sets.status.archived') },
            { value: 'all', label: t('sets.filter.all') },
          ]}
        />
        <Select
          aria-label={t('sets.filterCategory')}
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
          }}
          className="w-44"
          options={[
            { value: '', label: t('sets.filter.allCategories') },
            ...categories.map((c) => ({ value: c, label: c })),
          ]}
        />
        {sets.data ? (
          <p className="lx-num ml-auto text-sm text-muted" aria-live="polite">
            {t('sets.count', { count: visible.length })}
          </p>
        ) : null}
      </div>

      {sets.isPending ? (
        <div className="grid gap-2" aria-busy>
          <span className="sr-only">{t('common.loading')}</span>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : sets.error ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <p className="text-sm font-medium text-danger">{errorMessage(t, sets.error)}</p>
          <Button size="sm" onClick={() => void sets.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : all.length === 0 ? (
        <EmptyState
          icon={<ListPlus strokeWidth={1.5} />}
          title={t('sets.emptyTitle')}
          body={t('sets.emptyBody')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                icon={<Sparkles strokeWidth={1.5} />}
                onClick={() => {
                  setAiOpen(true);
                }}
              >
                {t('setAi.open')}
              </Button>
              <Button
                icon={<FileUp strokeWidth={1.5} />}
                onClick={() => {
                  setImportOpen(true);
                }}
              >
                {t('setImport.open')}
              </Button>
            </div>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Search strokeWidth={1.5} />}
          title={t('sets.noMatchTitle')}
          body={t('sets.noMatchBody')}
          action={
            <Button size="sm" onClick={reset}>
              {t('sets.resetFilters')}
            </Button>
          }
        />
      ) : (
        <SetsTable sets={visible} lang={i18n.language} />
      )}

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <AiCreateDialog open={aiOpen} onOpenChange={setAiOpen} />
    </div>
  );
}
