import type { HostView, ProofAttempt } from '@bidrix/game-engine';
import type { CommandAck } from '@bidrix/shared';
import { Check, Copy, Minus, Plus, Search, X } from 'lucide-react';
import { useMemo, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Button, cx, Dialog, IconButton, Kbd, TeamChip } from '../../ui/index.ts';
import {
  currentQuestion,
  duplicateCandidate,
  isRevealed,
  judgeCandidate,
  pendingAttempts,
  sideOf,
} from './actions.ts';
import { autoTake, searchAnswers, type SearchHit } from './solutionSearch.ts';

export type Verdict = 'correct' | 'wrong' | 'duplicate';

interface Props {
  view: HostView;
  run: (c: Command, key?: string) => Promise<boolean>;
  runAck: (c: Command, key?: string) => Promise<CommandAck | null>;
  isBusy: (key: string) => boolean;
  judge: (attemptId: string, verdict: Verdict, answerId?: string) => void;
  selected: ProofAttempt | null;
  onSelect: (attemptId: string) => void;
  /** Versuch, für den die Lösungssuche gerade eine Lösung zuordnet (`null` = Erfassen). */
  assignFor: string | null;
  onAssign: (attemptId: string | null) => void;
  captureRef: RefObject<HTMLInputElement | null>;
  /** Versuch, auf den die Auswahl zuletzt von selbst gerückt ist (`null` nach eigener Wahl). */
  autoMovedTo?: string | null;
  /** Zähler der automatischen Wechsel: jede Ansage neu. */
  autoMoveCount?: number;
}

function answerText(v: HostView, id: string | null | undefined) {
  return currentQuestion(v)?.answers.find((a) => a.id === id)?.text ?? '';
}

function Progress({ view, run, isBusy }: Pick<Props, 'view' | 'run' | 'isBusy'>) {
  const { t } = useTranslation();
  const p = view.round?.proving;
  const [endOpen, setEndOpen] = useState(false);
  if (!p) return null;
  const side = sideOf(view, p.sideId);
  const max = view.config.maxStrikes;
  const pct = Math.min(100, Math.round((p.correct / Math.max(1, p.target)) * 100));
  const paused = view.phase === 'paused';
  return (
    <div className="lx-plate grid gap-x-5 gap-y-3 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:items-center">
      <div className="grid content-start gap-1">
        {side ? (
          <TeamChip color={side.color} name={side.name} size="sm" className="justify-self-start" />
        ) : null}
        <span className="text-xs text-muted">{t('control.proof.proving')}</span>
      </div>
      <div className="grid gap-1.5">
        <p className="flex items-baseline gap-2">
          <span className="lx-figure text-[2.5rem]">{p.correct}</span>
          <span className="lx-num font-display text-xl font-bold text-muted">/ {p.target}</span>
          <span className="text-sm text-muted">
            {t('control.proof.remaining', { count: Math.max(0, p.target - p.correct) })}
          </span>
        </p>
        <div
          role="progressbar"
          aria-label={t('control.proof.progress')}
          aria-valuemin={0}
          aria-valuemax={p.target}
          aria-valuenow={p.correct}
          className="h-1.5 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-(--lx-dur-base) ease-out"
            style={{ width: `${String(pct)}%` }}
          />
        </div>
      </div>
      <div className="grid justify-items-start gap-1.5 sm:justify-items-end">
        <div className="flex items-center gap-1">
          <IconButton
            label={t('control.proof.strikeMinus')}
            icon={<Minus strokeWidth={1.5} />}
            size="sm"
            disabled={p.strikes === 0 || paused || isBusy('strike')}
            onClick={() => void run({ type: 'proof.strike', delta: -1 }, 'strike')}
          />
          <ol aria-label={t('control.proof.strikes', { strikes: p.strikes, max })} className="flex gap-1">
            {Array.from({ length: max }, (_, i) => (
              <li
                key={i}
                className={cx(
                  'grid size-7 place-items-center rounded-sm border-2',
                  i < p.strikes ? 'border-danger bg-danger text-danger-fg' : 'lx-state-pending',
                )}
              >
                {i < p.strikes ? <X aria-hidden className="size-4" strokeWidth={2.5} /> : null}
              </li>
            ))}
          </ol>
          <IconButton
            label={t('control.proof.strikePlus')}
            icon={<Plus strokeWidth={1.5} />}
            size="sm"
            disabled={paused || isBusy('strike')}
            onClick={() => void run({ type: 'proof.strike', delta: 1 }, 'strike')}
          />
        </div>
        <span className="text-xs text-muted">
          {t('control.proof.strikesLeft', { count: max - p.strikes })}
        </span>
      </div>
      <div className="flex justify-end">
        <Dialog
          open={endOpen}
          onOpenChange={setEndOpen}
          trigger={
            <Button size="sm" disabled={paused}>
              {t('control.proof.end')}
            </Button>
          }
          title={t('control.proof.endTitle')}
          description={t('control.proof.endBody', { correct: p.correct, target: p.target })}
          closeLabel={t('common.close')}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {(['success', 'failure'] as const).map((result) => (
              <Button
                key={result}
                variant={result === 'success' ? 'primary' : 'danger'}
                busy={isBusy('proof.end')}
                onClick={() => {
                  void run({ type: 'proof.end', result }, 'proof.end').then((ok) => {
                    if (ok) setEndOpen(false);
                  });
                }}
              >
                {t(`control.proof.result.${result}`)}
              </Button>
            ))}
          </div>
        </Dialog>
      </div>
    </div>
  );
}

function Candidates({ view, attempt }: { view: HostView; attempt: ProofAttempt }) {
  const { t } = useTranslation();
  const m = view.pendingMatch[attempt.id];
  const chips: { id: string; label: string; tone: 'exact' | 'fuzzy' | 'revealed' }[] = [];
  if (m?.exact) {
    const rev = isRevealed(view, m.exact.answerId);
    chips.push({
      id: m.exact.answerId,
      label: t(rev ? 'control.match.revealed' : 'control.match.exact', {
        answer: answerText(view, m.exact.answerId),
      }),
      tone: rev ? 'revealed' : 'exact',
    });
  }
  for (const s of m?.suggestions ?? []) {
    const rev = isRevealed(view, s.answerId);
    chips.push({
      id: s.answerId,
      label: rev
        ? t('control.match.revealed', { answer: answerText(view, s.answerId) })
        : t('control.match.fuzzy', { answer: answerText(view, s.answerId), pct: Math.round(s.score * 100) }),
      tone: rev ? 'revealed' : 'fuzzy',
    });
  }
  if (chips.length === 0) return <span className="text-xs text-muted">{t('control.match.none')}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {chips.map((c) => (
        <span
          key={c.id}
          className={cx(
            'inline-flex h-6 items-center rounded-full border px-2 text-xs font-semibold',
            c.tone === 'exact' && 'border-board-ink bg-board-ink text-board',
            c.tone === 'fuzzy' && 'border-board-ink',
            c.tone === 'revealed' && 'border-dashed border-board-muted text-muted',
          )}
        >
          {c.label}
        </span>
      ))}
    </span>
  );
}

function Inbox({ view, selected, onSelect, judge, onAssign, autoMovedTo = null, autoMoveCount = 0 }: Props) {
  const { t } = useTranslation();
  const pending = pendingAttempts(view);
  const name = (a: ProofAttempt) =>
    a.playerId ? (view.players.find((p) => p.id === a.playerId)?.name ?? '') : t('control.proof.byHost');
  const correct = selected ? judgeCandidate(view, selected.id) : null;
  const dup = selected ? duplicateCandidate(view, selected.id) : null;
  const paused = view.phase === 'paused';
  return (
    <section aria-labelledby="ctl-inbox-h" className="lx-board grid content-start gap-3 rounded-lg p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="ctl-inbox-h" className="text-sm font-semibold">
          {t('control.inbox')}
        </h3>
        <span className="lx-num text-xs text-muted">
          {t('control.proof.open', { count: pending.length })}
        </span>
      </div>
      <p aria-live="polite" className="sr-only">
        {autoMoveCount > 0 ? (
          <span key={autoMoveCount}>
            {autoMovedTo
              ? t('control.proof.movedTo', { text: pending.find((a) => a.id === autoMovedTo)?.text ?? '' })
              : t('control.proof.movedEmpty')}
          </span>
        ) : null}
      </p>
      {selected ? (
        <div role="group" aria-label={t('control.proof.verdicts')} className="grid grid-cols-2 gap-1.5">
          <Button
            variant="primary"
            size="sm"
            disabled={paused}
            aria-keyshortcuts="R"
            className="col-span-2 min-w-0 justify-between"
            onClick={() => {
              if (correct) judge(selected.id, 'correct', correct.answerId);
              else onAssign(selected.id);
            }}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <Check aria-hidden className="size-4 shrink-0" strokeWidth={2} />
              <span className="truncate">
                {correct
                  ? t('control.verdict.correctAs', { answer: answerText(view, correct.answerId) })
                  : t('control.verdict.correctPick')}
              </span>
            </span>
            <span aria-hidden>
              <Kbd>R</Kbd>
            </span>
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={paused}
            aria-keyshortcuts="F"
            className="justify-between"
            onClick={() => {
              judge(selected.id, 'wrong');
            }}
          >
            <span className="flex items-center gap-1.5">
              <X aria-hidden className="size-4" strokeWidth={2.5} />
              {t('control.verdict.wrong')}
            </span>
            <span aria-hidden>
              <Kbd>F</Kbd>
            </span>
          </Button>
          <Button
            size="sm"
            disabled={paused}
            aria-keyshortcuts="D"
            className="justify-between"
            onClick={() => {
              if (dup) judge(selected.id, 'duplicate', dup.answerId);
              else onAssign(selected.id);
            }}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <Copy aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
              <span className="truncate">{t('control.verdict.duplicate')}</span>
            </span>
            <span aria-hidden>
              <Kbd>D</Kbd>
            </span>
          </Button>
        </div>
      ) : null}
      {pending.length === 0 ? (
        <p className="rounded-sm border border-dashed border-board-muted px-3 py-4 text-sm">
          {t('control.proof.empty')}
        </p>
      ) : (
        <ul
          role="listbox"
          aria-label={t('control.inbox')}
          aria-activedescendant={selected ? `att-${selected.id}` : undefined}
          data-inbox
          tabIndex={0}
          className="grid max-h-[18rem] gap-1.5 overflow-y-auto rounded-sm"
        >
          {pending.map((a) => {
            const isSel = selected?.id === a.id;
            return (
              <li
                key={a.id}
                id={`att-${a.id}`}
                role="option"
                aria-selected={isSel}
                onClick={() => {
                  onSelect(a.id);
                }}
                className={cx(
                  'flex cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 rounded-sm border-2 px-2.5 py-1.5',
                  isSel
                    ? 'border-board-ink bg-surface-2'
                    : 'border-transparent bg-surface hover:bg-surface-2',
                  // Von selbst gewählt: deutlich markieren, bis die Regie selbst wählt.
                  isSel &&
                    autoMovedTo === a.id &&
                    'outline-2 outline-offset-2 outline-board-ink outline-dashed',
                )}
                data-auto={isSel && autoMovedTo === a.id ? '' : undefined}
              >
                <span className="min-w-0 font-display text-lg leading-tight font-bold break-words">
                  {a.text}
                </span>
                <Candidates view={view} attempt={a} />
                <span className="ml-auto shrink-0 text-xs text-muted">{name(a)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Freitext-Erfassung mit Lösungssuche, je ein Kommando (`proof.record` mit Urteil): Enter übernimmt einen exakten
 * Treffer oder den einzigen Anfangstreffer ab drei Zeichen (`autoTake`; aufgedeckt → „schon genannt“), sonst landet
 * der Begriff offen im Eingang – andere Treffer erst mit ↓ wählen. Shift+Enter erfasst als falsch.
 * Zuordnen (für einen offenen Versuch ohne Kandidaten): Enter wertet mit dem gewählten Treffer, Shift+Enter falsch.
 */
function Capture({ view, runAck, judge, assignFor, onAssign, captureRef }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  /** −1 = keine Auswahl mit ↓/↑: Enter nimmt nur einen sicheren obersten Treffer. */
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const q = currentQuestion(view);
  const revealed = useMemo(
    () => new Set(view.round?.reveals.map((r) => r.answerId) ?? []),
    [view.round?.reveals],
  );
  const hits = useMemo(() => searchAnswers(text, q?.answers ?? [], revealed), [text, q, revealed]);
  const target = assignFor ? pendingAttempts(view).find((a) => a.id === assignFor) : undefined;
  const assigning = target !== undefined;
  const chosen = active >= 0 ? hits[Math.min(active, hits.length - 1)] : autoTake(text, hits);
  const chosenIndex = chosen ? hits.indexOf(chosen) : -1;

  // Neuer Zuordnungsauftrag: Suchfeld leeren (Zustand während des Renderns angleichen statt per Effekt).
  const [prevAssign, setPrevAssign] = useState(assignFor);
  if (prevAssign !== assignFor) {
    setPrevAssign(assignFor);
    if (assignFor) {
      setText('');
      setActive(-1);
    }
  }

  const record = async (command: Command) => {
    setBusy(true);
    const ack = await runAck(command, 'record');
    setBusy(false);
    if (ack?.ok) {
      setText('');
      setActive(-1);
    }
  };

  const choose = (hit: SearchHit | undefined, wrong: boolean) => {
    const value = text.trim();
    if (assigning) {
      if (wrong) judge(target.id, 'wrong');
      else if (hit) judge(target.id, hit.revealed ? 'duplicate' : 'correct', hit.answerId);
      else return;
      onAssign(null);
      setText('');
      return;
    }
    if (!value || busy) return;
    const base = { type: 'proof.record', text: value };
    if (wrong) void record({ ...base, verdict: 'wrong' });
    else if (!hit) void record(base);
    else if (hit.revealed) void record({ ...base, answerId: hit.answerId, verdict: 'duplicate' });
    else void record({ ...base, answerId: hit.answerId });
  };

  const label = assigning
    ? t('control.capture.assignLabel', { text: target.text })
    : t('control.capture.label');
  const listId = 'ctl-hits';
  const open = hits.length > 0;
  return (
    <section aria-labelledby="ctl-capture-h" className="grid content-start gap-2">
      <h3 id="ctl-capture-h" className="sr-only">
        {t('control.capture.title')}
      </h3>
      <label htmlFor="ctl-capture" className="text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
          strokeWidth={1.5}
        />
        <input
          ref={captureRef}
          id="ctl-capture"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={chosen ? `hit-${String(chosenIndex)}` : undefined}
          aria-describedby="ctl-capture-hint"
          autoComplete="off"
          maxLength={200}
          value={text}
          disabled={view.phase === 'paused'}
          onChange={(e) => {
            setText(e.target.value);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && open) {
              e.preventDefault();
              setActive(Math.min(hits.length - 1, chosenIndex + 1));
            } else if (e.key === 'ArrowUp' && open) {
              e.preventDefault();
              setActive(Math.max(0, chosenIndex - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(chosen, e.shiftKey);
            } else if (e.key === 'Escape') {
              if (assigning) onAssign(null);
              else setText('');
              e.currentTarget.blur();
            }
          }}
          className={cx(
            'h-11 w-full rounded-sm border border-state bg-surface pr-3 pl-9 text-base text-ink placeholder:text-faint',
            'transition-[border-color] duration-(--lx-dur-fast) hover:border-ink/70 focus-visible:border-accent',
            assigning && 'border-2 border-accent',
          )}
          placeholder={assigning ? t('control.capture.assignPlaceholder') : t('control.capture.placeholder')}
        />
      </div>
      <p id="ctl-capture-hint" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1">
          <Kbd>Enter</Kbd> {t(assigning ? 'control.capture.enterAssign' : 'control.capture.enter')}
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>Shift+Enter</Kbd> {t('control.capture.shiftEnter')}
        </span>
        {assigning ? (
          <span className="inline-flex items-center gap-1">
            <Kbd>Esc</Kbd> {t('control.capture.cancel')}
          </span>
        ) : null}
      </p>
      <ul
        id={listId}
        role="listbox"
        aria-label={t('control.capture.hits')}
        className={cx('grid gap-1', !open && 'hidden')}
      >
        {hits.map((h, i) => (
          <li
            key={h.answerId}
            id={`hit-${String(i)}`}
            role="option"
            aria-selected={i === chosenIndex}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            onClick={() => {
              choose(h, false);
            }}
            className={cx(
              'flex h-9 cursor-pointer items-center justify-between gap-2 rounded-sm border px-3 text-sm',
              i === chosenIndex ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2',
              h.revealed && 'border-dashed',
            )}
          >
            <span className="min-w-0 truncate font-semibold">
              {h.text}
              {h.alias ? <span className="font-normal text-muted"> · {h.alias}</span> : null}
            </span>
            <span className="shrink-0 text-xs text-muted">
              {h.revealed ? t('control.capture.revealed') : t('control.capture.open')}
            </span>
          </li>
        ))}
      </ul>
      {text.trim() && !open ? <p className="text-xs text-muted">{t('control.capture.noHit')}</p> : null}
    </section>
  );
}

function Judged({ view }: { view: HostView }) {
  const { t } = useTranslation();
  const judged = (view.round?.proving?.attempts ?? [])
    .filter((a) => a.verdict !== 'pending')
    .slice(-6)
    .reverse();
  if (judged.length === 0) return null;
  return (
    <section aria-labelledby="ctl-judged-h" className="grid content-start gap-1.5">
      <h3 id="ctl-judged-h" className="text-xs font-semibold text-muted">
        {t('control.proof.judged')}
      </h3>
      <ol className="grid gap-1 text-sm">
        {judged.map((a) => (
          <li key={a.id} className="flex min-w-0 items-center gap-2">
            {a.verdict === 'correct' ? (
              <Check aria-hidden className="size-4 shrink-0 text-success" strokeWidth={2} />
            ) : a.verdict === 'wrong' ? (
              <X aria-hidden className="size-4 shrink-0 text-danger" strokeWidth={2.5} />
            ) : (
              <Copy aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.5} />
            )}
            <span className="min-w-0 truncate">
              <span className="sr-only">{t(`control.verdict.${a.verdict}`)}: </span>
              {a.text}
              {a.answerId && a.verdict !== 'wrong' && answerText(view, a.answerId) !== a.text ? (
                <span className="text-muted"> → {answerText(view, a.answerId)}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Beweispult: Fortschritt und Kreuze, Eingang mit Trefferkandidaten und R/F/D, Freitext-Erfassung mit Lösungssuche. */
export function ProofDesk(props: Props) {
  const { t } = useTranslation();
  if (!props.view.round?.proving) return null;
  return (
    <section aria-labelledby="ctl-proof-h" className="grid content-start gap-3">
      <h2 id="ctl-proof-h" className="sr-only">
        {t('control.proof.title')}
      </h2>
      <Progress view={props.view} run={props.run} isBusy={props.isBusy} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Inbox {...props} />
        <div className="grid content-start gap-4">
          <Capture {...props} />
          <Judged view={props.view} />
        </div>
      </div>
    </section>
  );
}
