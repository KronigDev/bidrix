import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useId, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { Button, IconButton, Spinner, Switch } from '../../ui/index.ts';
import { cx } from '../../ui/cx.ts';

export interface PickerQuestion {
  id: string;
  prompt: string;
  category: string;
  answerCount: number;
}

/** Auswahl im Dialog: `questionIds` null = alle Fragen in Set-Reihenfolge. */
export interface QuestionChoice {
  questionIds: string[] | null;
  shuffle: boolean;
}

export const ALL_QUESTIONS: QuestionChoice = { questionIds: null, shuffle: false };

export function usePublishedQuestions(setId: string) {
  return useQuery({
    queryKey: ['question-sets', setId, 'published-questions'],
    enabled: setId !== '',
    queryFn: async () =>
      (
        await api.get<{ versionNo: number; questions: PickerQuestion[] }>(
          `/api/question-sets/${encodeURIComponent(setId)}/published-questions`,
        )
      ).questions,
  });
}

/** Explizite Auswahl, die genau „alle in Set-Reihenfolge“ ist, wird wieder zum Standard `null`. */
export function normalizeChoice(ids: string[] | null, all: readonly string[] | undefined): string[] | null {
  if (ids === null || all === undefined) return ids;
  return ids.length === all.length && ids.every((id, i) => id === all[i]) ? null : ids;
}

/** Ausgewählte Fragen in Spielreihenfolge, dann die übrigen in Set-Reihenfolge. */
function rows(questions: PickerQuestion[], ids: string[] | null) {
  if (ids === null) return questions.map((q) => ({ q, selected: true }));
  const byId = new Map(questions.map((q) => [q.id, q]));
  const chosen = ids.flatMap((id) => {
    const q = byId.get(id);
    return q ? [{ q, selected: true }] : [];
  });
  const rest = questions.filter((q) => !ids.includes(q.id)).map((q) => ({ q, selected: false }));
  return [...chosen, ...rest];
}

interface Props {
  questions: PickerQuestion[] | undefined;
  loading: boolean;
  failed: boolean;
  value: QuestionChoice;
  onChange: (v: QuestionChoice) => void;
  rounds: number;
}

export function QuestionPicker({ questions, loading, failed, value, onChange, rounds }: Props) {
  const { t } = useTranslation();
  const base = useId();
  const legendId = `${base}-legend`;
  const counterId = `${base}-counter`;
  const errorId = `${base}-error`;

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Spinner /> {t('createRoom.q.loading')}
      </p>
    );
  }
  if (failed || !questions) {
    return <p className="text-sm text-muted">{t('createRoom.q.loadError')}</p>;
  }

  const all = questions.map((q) => q.id);
  const ids = value.questionIds ?? all;
  const list = rows(questions, value.questionIds);
  const short = ids.length < rounds;
  const set = (next: string[]) => {
    onChange({ ...value, questionIds: normalizeChoice(next, all) });
  };
  const toggle = (id: string, on: boolean) => {
    set(on ? [...ids.filter((x) => x !== id), id] : ids.filter((x) => x !== id));
  };
  const move = (id: string, by: -1 | 1) => {
    const from = ids.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[from], next[to]] = [next[to] as string, next[from] as string];
    set(next);
    // Erreicht die Frage den Rand, wird der Pfeil deaktiviert: Fokus bleibt in der Zeile.
    if (to === 0 || to === ids.length - 1) {
      requestAnimationFrame(() => {
        document.getElementById(`${base}-${id}`)?.focus();
      });
    }
  };
  const onKey = (id: string) => (e: KeyboardEvent) => {
    if (!e.altKey || value.shuffle) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(id, e.key === 'ArrowUp' ? -1 : 1);
    }
  };

  return (
    <fieldset
      aria-labelledby={legendId}
      aria-describedby={short ? `${counterId} ${errorId}` : counterId}
      className="grid min-w-0 gap-3"
    >
      <legend id={legendId} className="sr-only">
        {t('createRoom.q.title')}
      </legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={counterId} aria-live="polite" className="lx-num text-sm font-medium text-ink">
          {t('createRoom.q.counter', { selected: ids.length, total: all.length })}
        </p>
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              set(all);
            }}
          >
            {t('createRoom.q.all')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              set([]);
            }}
          >
            {t('createRoom.q.none')}
          </Button>
        </div>
      </div>
      <p className="text-[0.8125rem] text-muted">
        {value.shuffle ? t('createRoom.q.orderShuffled') : t('createRoom.q.orderHint')}
      </p>
      <ol className="grid max-h-72 gap-1.5 overflow-auto rounded-sm border border-line p-1.5">
        {list.map(({ q, selected }) => {
          const index = selected ? ids.indexOf(q.id) : -1;
          return (
            <li
              key={q.id}
              className={cx(
                'flex items-center gap-2 rounded-sm px-2 py-1.5',
                selected ? 'lx-plate' : 'lx-state-pending text-muted',
              )}
            >
              <span aria-hidden className="lx-num w-6 shrink-0 text-right font-mono text-xs text-faint">
                {selected ? index + 1 : '–'}
              </span>
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input
                  id={`${base}-${q.id}`}
                  type="checkbox"
                  value={q.id}
                  checked={selected}
                  onChange={(e) => {
                    toggle(q.id, e.target.checked);
                  }}
                  onKeyDown={selected ? onKey(q.id) : undefined}
                  className="mt-0.5 size-4 shrink-0 accent-accent"
                />
                <span className="grid min-w-0">
                  <span className={cx('text-sm font-medium', selected ? 'text-ink' : 'text-muted')}>
                    {q.prompt}
                  </span>
                  <span className="text-xs text-muted">
                    {q.category} · {t('createRoom.q.answers', { count: q.answerCount })}
                  </span>
                </span>
              </label>
              {selected && !value.shuffle ? (
                <span className="flex shrink-0 items-center">
                  <IconButton
                    label={t('createRoom.q.moveUp', { prompt: q.prompt })}
                    icon={<ArrowUp strokeWidth={1.5} />}
                    size="sm"
                    disabled={index === 0}
                    onClick={() => {
                      move(q.id, -1);
                    }}
                  />
                  <IconButton
                    label={t('createRoom.q.moveDown', { prompt: q.prompt })}
                    icon={<ArrowDown strokeWidth={1.5} />}
                    size="sm"
                    disabled={index === ids.length - 1}
                    onClick={() => {
                      move(q.id, 1);
                    }}
                  />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {short ? (
        <p id={errorId} role="alert" className="text-[0.8125rem] font-medium text-danger">
          {t('createRoom.q.tooFew', { count: rounds })}
        </p>
      ) : (
        <p className="text-[0.8125rem] text-muted">{t('createRoom.q.spareHint')}</p>
      )}
      <Switch
        checked={value.shuffle}
        onCheckedChange={(shuffle) => {
          onChange({ ...value, shuffle });
        }}
        label={t('createRoom.q.shuffle')}
        hint={t('createRoom.q.shuffleHint')}
      />
    </fieldset>
  );
}
