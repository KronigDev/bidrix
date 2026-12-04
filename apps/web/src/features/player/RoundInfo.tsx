import type { PlayerView } from '@bidrix/game-engine';
import { Check, Lightbulb, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { form, sideOf } from './PlayerStatus.tsx';

/** Frage der Runde: Kategorie, Frage, Hinweise. Lösungen enthält die Spieleransicht nicht. */
export function QuestionBlock({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const q = view.question;
  if (!q) return null;
  return (
    <section aria-labelledby="question-title" className="grid gap-2">
      <p className="text-sm font-medium text-accent-ink">{q.category}</p>
      <h1 id="question-title" className="font-display text-2xl leading-tight font-bold md:text-3xl">
        {q.prompt}
      </h1>
      {q.description ? <p className="text-muted">{q.description}</p> : null}
      {q.hints.length > 0 ? (
        <div className="grid gap-1">
          <h2 className="sr-only">{t('player.question.hints')}</h2>
          <ul className="grid gap-1 text-sm text-muted">
            {q.hints.map((h) => (
              <li key={h} className="flex items-start gap-2">
                <Lightbulb aria-hidden strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" />
                {h}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** Auflösung: Ausgang des Beweises, eigene Punkte der Runde, aufgedeckte Lösungen. */
export function Outcome({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const o = view.outcome;
  const f = form(view);
  if (!o) return null;
  const side = sideOf(view, o.sideId);
  const mine = view.me.sideId ? (o.awards[view.me.sideId] ?? 0) : 0;
  const ok = o.result === 'success';
  return (
    <section className="grid gap-4">
      <div
        role="status"
        className={cx(
          'flex items-start gap-3 rounded-lg border-2 px-4 py-3',
          ok ? 'border-success bg-success-soft text-success' : 'border-danger bg-danger-soft text-danger',
        )}
      >
        {ok ? (
          <Check aria-hidden strokeWidth={2.25} className="mt-0.5 size-5 shrink-0" />
        ) : (
          <X aria-hidden strokeWidth={2.25} className="mt-0.5 size-5 shrink-0" />
        )}
        <div className="grid gap-0.5">
          <p className="font-semibold">
            {t(`player.outcome.${o.result}.${f}`, { name: side?.name ?? '', correct: o.correct, bid: o.bid })}
          </p>
          {mine !== 0 ? (
            <p className="lx-num text-sm font-medium">
              {t(`player.outcome.award.${f}`, { points: mine > 0 ? `+${String(mine)}` : String(mine) })}
            </p>
          ) : null}
        </div>
      </div>
      {view.revealed.length > 0 ? (
        <section aria-labelledby="revealed-title" className="grid gap-2">
          <h2 id="revealed-title" className="text-sm font-semibold text-muted">
            {t('player.outcome.revealed', { count: view.revealed.length })}
          </h2>
          <ul className="flex flex-wrap gap-1.5">
            {view.revealed.map((r) => (
              <li key={r.answerId} className="lx-plate px-2.5 py-1 text-sm font-medium">
                {r.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
