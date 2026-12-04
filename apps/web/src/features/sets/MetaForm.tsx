import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, Field, Input, Select, Textarea } from '../../ui/index.ts';
import { ChipInput } from './AnswerRows.tsx';
import type { Difficulty, SetLanguage, SetMeta, Visibility } from './data.ts';
import { issueText, type Issue } from './validation.ts';

/** Prüft Set-Metadaten wie `SetMetaSchema` auf dem Server. */
export function validateMeta(m: SetMeta): Map<string, Issue> {
  const out = new Map<string, Issue>();
  const req = (path: 'title' | 'category', max: number) => {
    const v = m[path].trim();
    if (!v) out.set(path, { path, key: 'required' });
    else if (v.length > max) out.set(path, { path, key: 'tooLong', params: { max } });
  };
  req('title', 120);
  req('category', 80);
  if (m.description.length > 2000)
    out.set('description', { path: 'description', key: 'tooLong', params: { max: 2000 } });
  return out;
}

export function MetaForm({
  meta,
  onChange,
  errors,
  empty,
  onAddQuestion,
}: {
  meta: SetMeta;
  onChange: (m: SetMeta) => void;
  errors?: Map<string, Issue>;
  empty: boolean;
  onAddQuestion: () => void;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<SetMeta>) => {
    onChange({ ...meta, ...patch });
  };
  const e = (k: string) => {
    const i = errors?.get(k);
    return i ? issueText(t, i) : undefined;
  };
  return (
    <div className="grid gap-6">
      <h2 className="text-lg font-semibold">{t('setEditor.meta')}</h2>
      {empty ? (
        <EmptyState
          title={t('setEditor.emptyTitle')}
          body={t('setEditor.emptyBody')}
          action={
            <Button variant="primary" icon={<Plus strokeWidth={1.5} />} onClick={onAddQuestion}>
              {t('setEditor.addQuestion')}
            </Button>
          }
        />
      ) : null}
      <div className="grid gap-4">
        <Field label={t('sets.fields.title')} error={e('title')}>
          <Input
            value={meta.title}
            maxLength={120}
            onChange={(ev) => {
              set({ title: ev.target.value });
            }}
          />
        </Field>
        <Field label={t('sets.fields.description')} hint={t('common.optional')} error={e('description')}>
          <Textarea
            value={meta.description}
            maxLength={2000}
            onChange={(ev) => {
              set({ description: ev.target.value });
            }}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('sets.fields.category')} hint={t('sets.fields.categoryHint')} error={e('category')}>
            <Input
              value={meta.category}
              maxLength={80}
              onChange={(ev) => {
                set({ category: ev.target.value });
              }}
            />
          </Field>
          <Field label={t('sets.fields.difficulty')}>
            <Select
              value={meta.difficulty}
              onChange={(ev) => {
                set({ difficulty: ev.target.value as Difficulty });
              }}
              options={(['easy', 'medium', 'hard'] as const).map((d) => ({
                value: d,
                label: t(`sets.difficulty.${d}`),
              }))}
            />
          </Field>
          <Field label={t('sets.fields.language')}>
            <Select
              value={meta.language}
              onChange={(ev) => {
                set({ language: ev.target.value as SetLanguage });
              }}
              options={[
                { value: 'de', label: t('lang.de') },
                { value: 'en', label: t('lang.en') },
              ]}
            />
          </Field>
          <Field label={t('sets.fields.visibility')} hint={t(`sets.visibilityHint.${meta.visibility}`)}>
            <Select
              value={meta.visibility}
              onChange={(ev) => {
                set({ visibility: ev.target.value as Visibility });
              }}
              options={[
                { value: 'private', label: t('sets.visibility.private') },
                { value: 'instance', label: t('sets.visibility.instance') },
              ]}
            />
          </Field>
        </div>
        <div className="grid gap-1.5">
          <span className="text-[0.8125rem] font-medium text-ink">{t('sets.fields.tags')}</span>
          <ChipInput
            values={meta.tags}
            onChange={(tags) => {
              set({ tags });
            }}
            inputLabel={t('sets.fields.newTag')}
            removeLabel={(v) => t('sets.fields.removeTag', { tag: v })}
            placeholder={t('sets.fields.tagPlaceholder')}
            max={20}
            maxLength={40}
          />
        </div>
      </div>
    </div>
  );
}
