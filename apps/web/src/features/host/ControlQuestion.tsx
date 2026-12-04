import type { HostView, ProofAttempt } from '@bidrix/game-engine';
import { Check, Eye, Trophy, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Badge, Button, cx, TeamChip } from '../../ui/index.ts';
import { currentQuestion, isRevealed, shownPhase, sideOf } from './actions.ts';

interface Props {
  view: HostView;
  /** Beweisphase: gewählter offener Versuch – ein Klick auf eine Lösung wertet ihn damit. */
  selected: ProofAttempt | null;
  onPick: (answerId: string) => void;
  run: (c: Command, key?: string) => Promise<boolean>;
}

export function QuestionHead({ view }: { view: HostView }) {
  const { t } = useTranslation();
  const q = currentQuestion(view);
  if (!q) return null;
  const phase = shownPhase(view);
  return (
    <section aria-labelledby="ctl-q-h" className="grid gap-1.5">
      <h2 id="ctl-q-h" className="sr-only">
        {t('control.question')}
      </h2>
      <p className="font-display text-2xl leading-tight font-bold tracking-tight text-balance">{q.prompt}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
        <span className="lx-num">{t('control.answerCount', { count: q.answers.length })}</span>
        {q.ordered ? <span>{t('control.ordered')}</span> : null}
        {q.hints.length ? <span>{t('control.hints', { hints: q.hints.join(' · ') })}</span> : null}
        {phase === 'round_prep' ? <Badge tone="warning">{t('control.hiddenQuestion')}</Badge> : null}
      </div>
    </section>
  );
}

/** Ausgang der Runde: Erfolg/Misserfolg, Gebot, richtige Begriffe, Kreuze, Grund und Punkte je Seite. */
export function OutcomePanel({ view }: { view: HostView }) {
  const { t } = useTranslation();
  const o = view.round?.outcome;
  if (!o) return null;
  const side = sideOf(view, o.sideId);
  const ok = o.result === 'success';
  return (
    <section
      aria-labelledby="ctl-outcome-h"
      className="lx-board grid gap-3 rounded-lg p-4 sm:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="grid content-start gap-1.5">
        <h2 id="ctl-outcome-h" className="flex items-center gap-2 font-display text-2xl font-bold">
          {ok ? (
            <Trophy aria-hidden className="size-6" strokeWidth={1.5} />
          ) : (
            <X aria-hidden className="size-6" strokeWidth={2.5} />
          )}
          {t(ok ? 'control.outcome.success' : 'control.outcome.failure')}
        </h2>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {side ? <TeamChip color={side.color} name={side.name} size="sm" /> : null}
          <span className="lx-num">
            {t('control.outcome.line', { correct: o.correct, bid: o.bid, strikes: o.strikes })}
          </span>
        </p>
        <p className="text-xs text-muted">{t(`control.outcome.reason.${o.reason}`)}</p>
      </div>
      <ul aria-label={t('control.outcome.awards')} className="grid content-start gap-1 text-sm">
        {Object.entries(o.awards)
          .filter(([, d]) => d !== 0)
          .map(([id, d]) => (
            <li key={id} className="flex items-center justify-between gap-3">
              <span>{sideOf(view, id)?.name}</span>
              <span className="lx-num font-display text-lg font-bold">
                {d > 0 ? `+${String(d)}` : `−${String(-d)}`}
              </span>
            </li>
          ))}
        {Object.values(o.awards).every((d) => d === 0) ? (
          <li className="text-muted">{t('control.outcome.noPoints')}</li>
        ) : null}
      </ul>
    </section>
  );
}

/** Lösungsliste der Regie: Status je Lösung, Kandidaten des gewählten Versuchs, Aufdecken in der Auflösung. */
export function ControlSolutions({ view, selected, onPick, run }: Props) {
  const { t } = useTranslation();
  const q = currentQuestion(view);
  const r = view.round;
  if (!q || !r) return null;
  const resolving = view.phase === 'round_resolution';
  const proving = view.phase === 'proving' && selected !== null;
  const match = selected ? view.pendingMatch[selected.id] : undefined;
  const candidates = new Set([
    ...(match?.exact ? [match.exact.answerId] : []),
    ...(match?.suggestions.map((s) => s.answerId) ?? []),
  ]);
  const found = r.reveals.filter((x) => x.bySideId !== null).length;
  const answers = q.ordered ? [...q.answers].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)) : q.answers;
  return (
    <section aria-labelledby="ctl-sol-h" className="grid content-start gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="ctl-sol-h" className="text-sm font-semibold">
          {t('control.solutions')}
        </h2>
        <span className="lx-num text-xs text-muted">
          {t('control.found', { found, revealed: r.reveals.length, total: q.answers.length })}
        </span>
      </div>
      {proving ? (
        <p className="text-xs text-muted">{t('control.pickHint', { text: selected.text })}</p>
      ) : null}
      <ol className="grid gap-1 sm:grid-cols-2 2xl:grid-cols-3">
        {answers.map((a, i) => {
          const reveal = r.reveals.find((x) => x.answerId === a.id);
          const revealed = isRevealed(view, a.id);
          const cand = proving && candidates.has(a.id);
          const by = reveal?.bySideId ? sideOf(view, reveal.bySideId)?.name : null;
          const status = revealed
            ? by
              ? t('control.status.foundBy', { side: by })
              : t('control.status.revealed')
            : cand
              ? t('control.status.candidate')
              : t('control.status.open');
          const body = (
            <>
              <span className="lx-num w-5 shrink-0 text-right font-mono text-[0.6875rem] text-faint">
                {a.rank ?? i + 1}
              </span>
              <span className="grid min-w-0 flex-1 text-left">
                <span className={cx('truncate text-sm font-semibold', !revealed && !cand && 'text-muted')}>
                  {a.text}
                </span>
                <span className="truncate text-[0.6875rem] text-muted">
                  {status}
                  {a.aliases.length ? ` · ${a.aliases.join(', ')}` : ''}
                </span>
              </span>
            </>
          );
          return (
            <li
              key={a.id}
              className={cx(
                'flex min-h-10 items-center gap-2 rounded-sm border px-2 py-1',
                revealed
                  ? 'lx-board border-transparent'
                  : cand
                    ? 'border-2 border-accent'
                    : 'lx-state-pending',
              )}
            >
              {proving ? (
                <button
                  type="button"
                  onClick={() => {
                    onPick(a.id);
                  }}
                  className="lx-press flex min-w-0 flex-1 items-center gap-2 rounded-sm"
                >
                  {body}
                  {/* Name = sichtbarer Inhalt + Aktion (WCAG 2.5.3 „Label in Name“), kein ersetzendes aria-label. */}
                  <span className="sr-only">
                    , {t(revealed ? 'control.pickDuplicate' : 'control.pickCorrect')}
                  </span>
                </button>
              ) : (
                <span className="flex min-w-0 flex-1 items-center gap-2">{body}</span>
              )}
              {revealed ? (
                <Check aria-hidden className="size-4 shrink-0" strokeWidth={2} />
              ) : resolving ? (
                <Button
                  size="sm"
                  className="h-7 px-2"
                  icon={<Eye strokeWidth={1.5} />}
                  aria-label={`${t('control.reveal')}: ${a.text}`}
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
  );
}
