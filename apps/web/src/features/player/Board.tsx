import type { PlayerView, RevealedAnswer, Slot } from '@bidrix/game-engine';
import { Repeat2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, cx } from '../../ui/index.ts';

/** Frage der Runde: Kategorie, Fragestellung, Beschreibung, Hinweise, Anzahl gesuchter Antworten. */
export function QuestionBlock({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const q = view.question;
  if (!q) return null;
  return (
    <section aria-labelledby="question-prompt" className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="accent">{q.category}</Badge>
        {q.answerCount !== null ? (
          <span className="lx-num text-xs text-muted">
            {t('player.question.answerCount', { count: q.answerCount })}
          </span>
        ) : null}
      </div>
      <h1 id="question-prompt" className="text-xl leading-snug font-semibold">
        {q.prompt}
      </h1>
      {q.description ? <p className="text-sm text-muted">{q.description}</p> : null}
      {q.hints.length > 0 ? (
        <div className="text-sm">
          <h2 className="font-medium">{t('player.question.hints')}</h2>
          <ul className="mt-1 list-disc pl-5 text-muted">
            {q.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** Tafel mit den Steckplätzen: aufgedeckt = volles Schild, verdeckt = gestrichelt, Duplikat = schraffiert. */
export function Board({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  if (!view.question) return null;
  const nameOf = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? null;
  const dup = view.lastAttempt?.verdict === 'duplicate' ? view.lastAttempt.answerText : null;
  const slots: Slot[] =
    view.slots ?? view.revealed.map((r, index) => ({ index, rank: null, revealed: r }) satisfies Slot);

  return (
    <section aria-labelledby="board-title" className="lx-board rounded-lg bg-board p-3 text-board-ink">
      <h2 id="board-title" className="px-1 pb-2 text-sm font-semibold">
        {t('player.board.title')}
        <span className="lx-num font-normal text-board-muted">
          {' '}
          {view.revealed.length}
          {view.slots ? ` / ${String(view.slots.length)}` : null}
        </span>
      </h2>
      {slots.length === 0 ? (
        <p className="rounded-sm border-2 border-dashed border-board-muted px-3 py-3 text-sm text-board-muted">
          {t('player.board.empty')}
        </p>
      ) : (
        <ol className="grid grid-cols-2 gap-1.5">
          {slots.map((slot) => (
            <SlotPlate
              key={slot.index}
              slot={slot}
              by={nameOf(slot.revealed?.byPlayerId ?? null)}
              duplicate={dup !== null && slot.revealed?.text === dup}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function SlotPlate({ slot, by, duplicate }: { slot: Slot; by: string | null; duplicate: boolean }) {
  const { t } = useTranslation();
  const number = slot.rank ?? slot.index + 1;
  const r: RevealedAnswer | null = slot.revealed;
  if (!r) {
    return (
      <li className="flex min-h-11 items-center gap-2 rounded-sm border-2 border-dashed border-board-muted px-2.5 text-board-muted">
        <span className="lx-num text-sm font-semibold">{number}</span>
        <span className="sr-only">{t('player.board.hidden')}</span>
      </li>
    );
  }
  return (
    <li
      className={cx(
        'lx-plate flex min-h-11 items-center gap-2 px-2.5 py-1.5 text-ink',
        duplicate && 'lx-state-conflict border-warning',
      )}
    >
      <span className="lx-num self-start pt-0.5 text-sm font-semibold text-muted">{number}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium break-words">{r.text}</span>
        {duplicate ? (
          <span className="flex items-center gap-1 text-xs font-medium text-warning">
            <Repeat2 aria-hidden strokeWidth={1.5} className="size-3.5 shrink-0" />
            {t('player.board.duplicate')}
          </span>
        ) : by ? (
          <span className="block truncate text-xs text-muted">{t('player.board.foundBy', { name: by })}</span>
        ) : null}
      </span>
    </li>
  );
}
