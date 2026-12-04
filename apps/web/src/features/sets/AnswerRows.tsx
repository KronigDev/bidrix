import type { Answer } from '@bidrix/shared';
import { Plus, X } from 'lucide-react';
import { useId, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, cx, IconButton, Input, inputClass } from '../../ui/index.ts';
import { localId } from './data.ts';
import { move, SortableList } from './Sortable.tsx';

/** Chips mit Eingabefeld: Enter übernimmt, Backspace im leeren Feld entfernt den letzten Eintrag. */
export function ChipInput({
  values,
  onChange,
  inputLabel,
  removeLabel,
  placeholder,
  invalid,
  max,
  maxLength,
}: {
  values: string[];
  onChange: (v: string[]) => void;
  inputLabel: string;
  removeLabel: (value: string) => string;
  placeholder?: string;
  invalid?: boolean;
  max: number;
  maxLength: number;
}) {
  const [draft, setDraft] = useState('');
  const commit = () => {
    const v = draft.trim();
    if (!v) return;
    if (!values.some((x) => x.toLocaleLowerCase() === v.toLocaleLowerCase()) && values.length < max)
      onChange([...values, v]);
    setDraft('');
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Backspace' && draft === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };
  return (
    <div
      className={cx(
        inputClass,
        'flex min-h-10 flex-wrap items-center gap-1 px-1.5 py-1 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/25',
        invalid && 'border-danger',
      )}
    >
      {values.map((v) => (
        <span
          key={v}
          className="inline-flex h-7 items-center gap-1 rounded-sm bg-surface-2 pl-2 text-[0.8125rem] text-ink"
        >
          {v}
          <button
            type="button"
            aria-label={removeLabel(v)}
            onClick={() => {
              onChange(values.filter((x) => x !== v));
            }}
            className="grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:text-ink"
          >
            <X aria-hidden strokeWidth={1.5} className="size-3.5" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        maxLength={maxLength}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onKeyDown={key}
        onBlur={commit}
        aria-label={inputLabel}
        aria-invalid={invalid || undefined}
        placeholder={values.length === 0 ? placeholder : undefined}
        disabled={values.length >= max}
        className="h-7 min-w-24 flex-1 bg-transparent px-1 text-sm text-ink outline-none placeholder:text-faint focus-visible:outline-none"
      />
    </div>
  );
}

const toNum = (v: string): number | null => (v.trim() === '' ? null : Number(v));

function nextRank(answers: Answer[]): number {
  return answers.reduce((m, a) => Math.max(m, a.rank ?? 0), 0) + 1;
}

export function newAnswer(text: string, answers: Answer[], ordered: boolean): Answer {
  return { id: localId('a'), text, aliases: [], points: null, rank: ordered ? nextRank(answers) : null };
}

/**
 * Antwortzeilen einer Frage: Text, Aliasse (Chips), Punkte, Rang. `errors` enthält Meldungen je relativem Pfad
 * (`answers.2.text`); Duplikate werden als Konflikt (Schraffur) markiert.
 */
export function AnswerRows({
  answers,
  ordered,
  onChange,
  errors,
  conflicts,
}: {
  answers: Answer[];
  ordered: boolean;
  onChange: (a: Answer[]) => void;
  errors: Map<string, string>;
  conflicts: Set<number>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const hintId = useId();
  const set = (i: number, patch: Partial<Answer>) => {
    onChange(answers.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  };
  const add = (texts: string[]) => {
    const next = [...answers];
    for (const text of texts) {
      if (next.length >= 200) break;
      next.push(newAnswer(text, next, ordered));
    }
    onChange(next);
  };
  const addDraft = () => {
    const v = draft.trim();
    if (!v) return;
    add([v]);
    setDraft('');
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!/[\r\n]/u.test(text)) return;
    e.preventDefault();
    const lines = text
      .split(/\r?\n/u)
      .map((l) => l.trim())
      .filter(Boolean);
    add([...(draft.trim() ? [draft.trim()] : []), ...lines]);
    setDraft('');
  };
  const rowErrors = (i: number) =>
    (['text', 'aliases', 'points', 'rank', 'id'] as const).flatMap((f) => {
      const m = errors.get(`answers.${String(i)}.${f}`);
      return m ? [m] : [];
    });

  return (
    <div className="grid gap-2">
      {answers.length > 0 ? (
        <SortableList
          items={answers}
          label={t('setEditor.a.list')}
          onMove={(from, to) => {
            onChange(move(answers, from, to));
          }}
          className="grid gap-1.5"
          render={(a, i, handle) => {
            const n = i + 1;
            const errs = rowErrors(i);
            const conflict = conflicts.has(i);
            const p = (f: string) => errors.has(`answers.${String(i)}.${f}`);
            return (
              <div
                className={cx(
                  'lx-plate grid gap-1.5 p-1.5',
                  conflict && 'lx-state-conflict border-danger/60',
                  !conflict && errs.length > 0 && 'border-danger/60',
                )}
              >
                <div className="flex flex-wrap items-start gap-1.5">
                  {handle(t('setEditor.a.move', { n }))}
                  <span className="lx-num grid h-10 w-6 shrink-0 place-items-center font-mono text-xs text-faint">
                    {n}
                  </span>
                  <Input
                    value={a.text}
                    maxLength={200}
                    onChange={(e) => {
                      set(i, { text: e.target.value });
                    }}
                    aria-label={t('setEditor.a.text', { n })}
                    aria-invalid={p('text') || undefined}
                    className="min-w-40 flex-[2_1_12rem]"
                  />
                  <div className="min-w-48 flex-[3_1_16rem]">
                    <ChipInput
                      values={a.aliases}
                      onChange={(aliases) => {
                        set(i, { aliases });
                      }}
                      inputLabel={t('setEditor.a.newAlias', { n })}
                      removeLabel={(v) => t('setEditor.a.removeAlias', { alias: v })}
                      placeholder={t('setEditor.a.aliasPlaceholder')}
                      invalid={p('aliases')}
                      max={30}
                      maxLength={200}
                    />
                  </div>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    value={a.points ?? ''}
                    placeholder={t('setEditor.a.pointsDefault')}
                    onChange={(e) => {
                      set(i, { points: toNum(e.target.value) });
                    }}
                    aria-label={t('setEditor.a.points', { n })}
                    aria-invalid={p('points') || undefined}
                    className="lx-num w-20 shrink-0"
                  />
                  {ordered ? (
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={500}
                      value={a.rank ?? ''}
                      onChange={(e) => {
                        set(i, { rank: toNum(e.target.value) });
                      }}
                      aria-label={t('setEditor.a.rank', { n })}
                      aria-invalid={p('rank') || undefined}
                      className="lx-num w-20 shrink-0"
                    />
                  ) : null}
                  <IconButton
                    label={t('setEditor.a.remove', { n })}
                    icon={<X strokeWidth={1.5} />}
                    tone="danger"
                    onClick={() => {
                      onChange(answers.filter((_, j) => j !== i));
                    }}
                  />
                </div>
                {errs.length > 0 ? (
                  <ul className="grid gap-0.5 pb-0.5 pl-[4.5rem] text-[0.8125rem] font-medium text-danger">
                    {errs.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          }}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 rounded-sm border border-dashed border-line-strong p-1.5">
        <span className="grid size-8 shrink-0 place-items-center text-faint">
          <Plus aria-hidden strokeWidth={1.5} className="size-4" />
        </span>
        <Input
          value={draft}
          maxLength={2000}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addDraft();
            }
          }}
          onPaste={paste}
          aria-label={t('setEditor.a.new')}
          aria-describedby={hintId}
          placeholder={t('setEditor.a.newPlaceholder')}
          className="min-w-48 flex-1"
          disabled={answers.length >= 200}
        />
        <Button size="sm" onClick={addDraft} disabled={!draft.trim()}>
          {t('setEditor.a.add')}
        </Button>
      </div>
      <p id={hintId} className="text-[0.8125rem] text-muted">
        {t('setEditor.a.pasteHint')}
      </p>
    </div>
  );
}
