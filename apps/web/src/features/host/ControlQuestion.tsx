import type { HostView } from '@bidrix/game-engine';
import { Check, Eye } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Button, cx, Field, Input, Kbd } from '../../ui/index.ts';
import { currentQuestion, pendingAttempt, suggestedAnswerId } from './actions.ts';

interface Props {
  view: HostView;
  selected: string | null;
  onSelect: (answerId: string | null) => void;
  onAccept: (answerId: string) => void;
  run: (c: Command, key?: string) => Promise<boolean>;
}

const JUDGING = new Set(['answer_submitted', 'answer_review']);

function RecordForm({ run }: { run: Props['run'] }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const v = text.trim();
        if (!v) return;
        void run({ type: 'answer.record', text: v }, 'record').then((ok) => {
          if (ok) setText('');
        });
      }}
    >
      <div className="flex items-end gap-2">
        <Field label={t('control.record')} className="grid min-w-32 flex-1 gap-1.5">
          <Input
            value={text}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </Field>
        <Button type="submit" disabled={!text.trim()}>
          {t('control.recordSubmit')}
        </Button>
      </div>
      <p className="text-[0.8125rem] text-muted">{t('control.recordHint')}</p>
    </form>
  );
}

export function ControlQuestion({ view, selected, onSelect, onAccept, run }: Props) {
  const { t } = useTranslation();
  const q = currentQuestion(view);
  const r = view.round;
  if (!q || !r) return null;
  const phase = view.phase === 'paused' ? (view.paused?.resumePhase ?? view.phase) : view.phase;
  const name = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? '';
  const attempt = pendingAttempt(view);
  const suggested = suggestedAnswerId(view);
  const fuzzy = new Map((view.pendingMatch?.suggestions ?? []).map((s) => [s.answerId, s.score]));
  const judging = JUDGING.has(view.phase);
  const resolving = view.phase === 'round_resolution';
  const found = r.reveals.filter((x) => x.byPlayerId !== null).length;

  return (
    <div className="grid content-start gap-6">
      <section aria-labelledby="ctl-q-h" className="grid gap-2">
        <h2 id="ctl-q-h" className="sr-only">
          {t('control.question')}
        </h2>
        <p className="font-display text-2xl font-bold tracking-tight text-balance">{q.prompt}</p>
        {phase === 'round_prep' ? <p className="text-sm text-muted">{t('control.hiddenQuestion')}</p> : null}
      </section>

      {phase === 'answering' || judging ? (
        <section
          aria-labelledby="ctl-inbox-h"
          className="lx-board grid gap-3 rounded-md bg-board p-4 text-board-ink"
        >
          <h2 id="ctl-inbox-h" className="sr-only">
            {t('control.inbox')}
          </h2>
          {attempt ? (
            <div className="grid gap-1" aria-live="polite">
              <p className="text-sm text-board-muted">
                {t('control.attemptBy', { name: name(attempt.playerId) })}
              </p>
              <p className="font-display text-3xl font-bold break-words">{attempt.text}</p>
              <p className="text-sm">
                {suggested ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-board-muted">{t('control.suggestion')}:</span>
                    <strong>{q.answers.find((a) => a.id === suggested)?.text}</strong>
                    <Kbd>Enter</Kbd>
                  </span>
                ) : (
                  <span className="text-board-muted">{t('control.noMatch')}</span>
                )}
              </p>
            </div>
          ) : (
            <p className="text-sm">{t('control.waiting', { name: name(r.activePlayerId) })}</p>
          )}
        </section>
      ) : null}
      {phase === 'answering' && view.phase !== 'paused' ? <RecordForm run={run} /> : null}

      <section aria-labelledby="ctl-sol-h" className="grid gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="ctl-sol-h" className="text-sm font-semibold">
            {t('control.solutions')}
          </h2>
          <span className="lx-num text-xs text-muted">
            {t('control.found', { found, total: q.answers.length })}
          </span>
        </div>
        <ol className="grid gap-1.5 sm:grid-cols-2">
          {q.answers.map((a, i) => {
            const reveal = r.reveals.find((x) => x.answerId === a.id);
            const assigned = r.assignedAnswerId === a.id;
            const isSuggested = suggested === a.id;
            const score = fuzzy.get(a.id);
            const status = reveal
              ? 'revealed'
              : assigned
                ? 'assigned'
                : isSuggested
                  ? 'exact'
                  : score !== undefined && attempt
                    ? 'suggested'
                    : 'open';
            const isSelected = selected === a.id;
            return (
              <li
                key={a.id}
                className={cx(
                  'lx-plate flex items-center gap-2 px-2.5 py-1.5',
                  status === 'open' && 'lx-state-pending',
                  status === 'revealed' && 'border-board bg-board text-board-ink',
                  (status === 'exact' || status === 'assigned') && 'border-2 border-accent',
                  // Auswahlrahmen: auf der Tafel in Textfarbe (≥ 3:1 gegen Tafel und Seite), sonst Fokusfarbe.
                  isSelected && 'outline-2 outline-offset-1',
                  isSelected && (status === 'revealed' ? 'outline-ink' : 'outline-focus'),
                )}
              >
                <span
                  className={cx(
                    'lx-num w-6 shrink-0 text-right font-mono text-xs',
                    status === 'revealed' ? 'text-board-muted' : 'text-faint',
                  )}
                >
                  {a.rank ?? i + 1}
                </span>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelect(isSelected ? null : a.id);
                  }}
                  className={cx(
                    'grid min-w-0 flex-1 rounded-sm text-left',
                    // Fokusring liegt auf der Tafelzeile: board-ink statt Fokusfarbe.
                    status === 'revealed' && '[--lx-focus:var(--lx-board-ink)]',
                  )}
                >
                  <span className={cx('truncate font-medium', status === 'open' && 'text-muted')}>
                    {a.text}
                  </span>
                  <span
                    className={cx(
                      'truncate text-xs',
                      status === 'revealed' ? 'text-board-muted' : 'text-muted',
                    )}
                  >
                    {status === 'revealed'
                      ? reveal?.byPlayerId
                        ? `${t('control.status.revealed')} · ${t('control.by', { name: name(reveal.byPlayerId) })}`
                        : t('control.auto')
                      : status === 'suggested'
                        ? `${t('control.status.suggested')} · ${t('control.score', { pct: Math.round((score ?? 0) * 100) })}`
                        : t(`control.status.${status}`)}
                    {a.aliases.length ? ` · ${a.aliases.join(', ')}` : ''}
                  </span>
                </button>
                {reveal ? (
                  <Check aria-hidden className="size-4 shrink-0 text-board-ink" strokeWidth={2} />
                ) : judging ? (
                  <Button
                    size="sm"
                    variant={isSuggested ? 'primary' : 'secondary'}
                    onClick={() => {
                      onAccept(a.id);
                    }}
                    aria-label={`${t('control.accept')}: ${a.text}`}
                  >
                    <Check aria-hidden className="size-4" strokeWidth={2} />
                  </Button>
                ) : resolving ? (
                  <Button
                    size="sm"
                    icon={<Eye strokeWidth={1.5} />}
                    onClick={() => void run({ type: 'reveal.one', answerId: a.id }, `reveal:${a.id}`)}
                  >
                    {t('control.reveal')}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
