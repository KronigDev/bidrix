import type { HostView } from '@bidrix/game-engine';
import { Trophy } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useShortcuts } from '../../lib/shortcuts.ts';
import type { GameSocketApi } from '../../lib/socket.ts';
import { buttonClass, ConfirmDialog, cx, TeamChip } from '../../ui/index.ts';
import {
  availableActions,
  duplicateCandidate,
  judgeCandidate,
  pendingAttempts,
  shownPhase,
  type ControlAction,
} from './actions.ts';
import { BidDesk, type BidEntryHandle } from './BidDesk.tsx';
import { actionLabel, ControlActions, TimerPanel } from './ControlActions.tsx';
import { ControlLog } from './ControlLog.tsx';
import { ControlSolutions, OutcomePanel, QuestionHead } from './ControlQuestion.tsx';
import { ControlSides } from './ControlSides.tsx';
import type { RoomInfo } from './InvitePanel.tsx';
import { PhaseBar } from './PhaseBar.tsx';
import { ProofDesk, type Verdict } from './ProofDesk.tsx';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import type { useCommand } from '../../lib/useCommand.ts';

/** So lange schluckt das Pult P/R/F/D nach einem automatischen Wechsel von Auswahl oder Bietzug. */
export const SHORTCUT_GUARD_MS = 300;

interface Props {
  room: RoomInfo;
  view: HostView;
  socket: GameSocketApi<HostView>;
  cmd: ReturnType<typeof useCommand>;
}

function Ranking({ view, title }: { view: HostView; title: string }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="ctl-rank-h" className="grid content-start gap-2">
      <h2 id="ctl-rank-h" className="flex items-center gap-2 font-display text-xl font-bold">
        <Trophy aria-hidden className="size-5 text-accent-ink" strokeWidth={1.5} />
        {title}
      </h2>
      <ol className="grid gap-1.5">
        {view.results.rows.map((row) => (
          <li
            key={row.sideId}
            className={cx(
              'lx-plate flex items-center gap-3 px-3 py-2',
              row.rank === 1 && 'border-2 border-accent',
            )}
          >
            <span className="lx-num w-8 font-display text-lg font-bold">{row.rank}.</span>
            <TeamChip color={row.color} name={row.name} size="sm" />
            <span className="min-w-0 flex-1 truncate text-xs text-muted">{row.memberNames.join(', ')}</span>
            <span className="lx-num font-display text-xl font-bold">
              {t('control.points', { count: row.score })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Results({ view }: { view: HostView }) {
  const { t } = useTranslation();
  if (view.phase === 'aborted') return <p className="py-10 text-center text-muted">{t('control.aborted')}</p>;
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4 py-6">
      <Ranking view={view} title={view.results.tie ? t('control.resultsTie') : t('control.results')} />
      <Link to="/app" className={cx(buttonClass('secondary', 'md'), 'justify-self-start')}>
        {t('control.toOverview')}
      </Link>
    </div>
  );
}

/** Hält die Pulthöhe auf den Rest des Fensters: die Spalten scrollen einzeln, die Seite nicht. */
function useFitToViewport() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => {
      el.style.setProperty(
        '--desk-top',
        `${String(Math.round(el.getBoundingClientRect().top + window.scrollY))}px`,
      );
    };
    set();
    window.addEventListener('resize', set);
    const ro = new ResizeObserver(set);
    ro.observe(document.body);
    return () => {
      window.removeEventListener('resize', set);
      ro.disconnect();
    };
  }, []);
  return ref;
}

export function Control({ view, socket, cmd }: Props) {
  const { t } = useTranslation();
  const actions = availableActions(view);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assignRaw, setAssignFor] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [confirm, setConfirm] = useState<ControlAction | null>(null);
  const entryRef = useRef<BidEntryHandle | null>(null);
  const captureRef = useRef<HTMLInputElement | null>(null);
  const deskRef = useFitToViewport();
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  });
  // Sperre je Versuch: solange das Urteil unterwegs ist (∞) und danach bis einschließlich der bestätigten Version.
  // Erst ein neuerer Stand mit demselben offenen Versuch (nach „Rückgängig“) gibt ihn wieder frei.
  const locks = useRef(new Map<string, number>());
  /**
   * Schutz vor Doppeldruck: Wechselt die Auswahl oder der Bietzug von selbst, ignorieren P/R/F/D kurz die Taste –
   * sonst träfe der zweite Druck schon den nächsten Versuch bzw. die nächste Seite.
   */
  const guardUntil = useRef(0);

  const phase = shownPhase(view);
  const live = view.phase !== 'paused';
  const pending = pendingAttempts(view);
  const ids = pending.map((a) => a.id);
  // Verschwindet der gewählte Versuch, rückt die Auswahl auf den nächsten in der bisherigen Reihenfolge – nicht an
  // den Anfang. Der Doppeldruckschutz greift immer; angesagt und markiert wird nur, wenn ein anderer Weg (zweites
  // Gerät, Engine) gewertet hat – nach dem eigenen Urteil ist der Wechsel erwartet.
  // Zustand während des Renderns angleichen statt per Effekt.
  const [prevIds, setPrevIds] = useState(ids);
  /** n: Zähler für den Schutz, a: Zähler der Ansagen, to: markierter Versuch (nur bei fremdem Urteil). */
  const [autoMove, setAutoMove] = useState<{ n: number; a: number; to: string | null }>({
    n: 0,
    a: 0,
    to: null,
  });
  /** Versuche, die dieses Pult selbst gewertet hat. */
  const [ownJudged, setOwnJudged] = useState<ReadonlySet<string>>(() => new Set());
  if (prevIds.join('|') !== ids.join('|')) {
    setPrevIds(ids);
    const before = selectedId !== null && prevIds.includes(selectedId) ? selectedId : (prevIds[0] ?? null);
    if (before !== null && !ids.includes(before)) {
      const next =
        prevIds.slice(prevIds.indexOf(before) + 1).find((id) => ids.includes(id)) ?? ids.at(-1) ?? null;
      setSelectedId(next);
      const own = ownJudged.has(before);
      setAutoMove((m) => (own ? { n: m.n + 1, a: m.a, to: null } : { n: m.n + 1, a: m.a + 1, to: next }));
    }
  }
  const selected = pending.find((a) => a.id === selectedId) ?? pending[0] ?? null;
  const select = (id: string | null) => {
    setSelectedId(id);
    setAutoMove((m) => ({ ...m, to: null }));
  };
  const { run, runAck } = cmd;

  // Zuordnen gilt nur, solange der Versuch noch offen ist.
  const assignFor = assignRaw !== null && pending.some((a) => a.id === assignRaw) ? assignRaw : null;

  const judge = useCallback(
    (attemptId: string, verdict: Verdict, answerId?: string) => {
      const prev = locks.current.get(attemptId);
      if (prev !== undefined && viewRef.current.version <= prev) return;
      locks.current.set(attemptId, Number.POSITIVE_INFINITY);
      setOwnJudged((s) => new Set(s).add(attemptId));
      const command = { type: 'proof.judge', attemptId, verdict, ...(answerId ? { answerId } : {}) };
      void runAck(command, `judge:${attemptId}`).then((ack) => {
        if (ack === null) {
          if (prev === undefined) locks.current.delete(attemptId);
          else locks.current.set(attemptId, prev);
        } else if (ack.ok) locks.current.set(attemptId, ack.version);
        else locks.current.delete(attemptId);
      });
    },
    [runAck, setOwnJudged],
  );

  const openAssign = (attemptId: string) => {
    select(attemptId);
    setAssignFor(attemptId);
    captureRef.current?.focus();
  };
  const pick = (answerId: string) => {
    if (!selected) return;
    const revealed = view.round?.reveals.some((r) => r.answerId === answerId) ?? false;
    judge(selected.id, revealed ? 'duplicate' : 'correct', answerId);
  };

  const perform = async (a: ControlAction) => cmd.run(a.command, a.id);
  /** Löst eine Aktion aus; `false`, wenn es keine (aktive) gibt – das Kürzel behält dann seine Standardwirkung. */
  const trigger = (a: ControlAction | undefined): boolean => {
    if (!a || a.disabled) return false;
    if (a.confirm) setConfirm(a);
    else void perform(a);
    return true;
  };
  const turnKey = `${String(view.round?.bidding?.turnSideId)}:${String(view.round?.bidding?.history.length ?? -1)}`;
  const lastTurn = useRef(turnKey);
  useEffect(() => {
    if (turnKey === lastTurn.current) return;
    lastTurn.current = turnKey;
    guardUntil.current = Date.now() + SHORTCUT_GUARD_MS;
  }, [turnKey]);
  useEffect(() => {
    if (autoMove.n > 0) guardUntil.current = Date.now() + SHORTCUT_GUARD_MS;
  }, [autoMove.n]);
  /** `true`, solange der Doppeldruckschutz gilt (die Taste wird geschluckt). */
  const guarded = () => Date.now() < guardUntil.current;
  /** Pfeile wählen im Eingang nur, wenn der Fokus nicht in einer scrollbaren Spalte liegt (dort scrollen sie). */
  const arrowsForInbox = () => {
    const el = document.activeElement;
    if (!el || el === document.body) return true;
    if (el.closest('[role="listbox"][data-inbox]')) return true;
    return el.closest('[data-desk-column]') === null;
  };
  const proving = phase === 'proving' && live;
  const bidding = phase === 'bidding' && live;

  useShortcuts({
    Digit: (e) => {
      if (!bidding || !entryRef.current) return false;
      entryRef.current.typeDigit(e.key);
      return true;
    },
    P: () => {
      const b = view.round?.bidding;
      if (!bidding || !b?.turnSideId || b.highBid === null) return false;
      if (guarded()) return true;
      void run({ type: 'bid.pass', sideId: b.turnSideId }, 'pass');
      return true;
    },
    R: () => {
      if (!proving || !selected) return false;
      if (guarded()) return true;
      const c = judgeCandidate(view, selected.id);
      if (c) judge(selected.id, 'correct', c.answerId);
      else openAssign(selected.id);
      return true;
    },
    F: () => {
      if (!proving || !selected) return false;
      if (guarded()) return true;
      judge(selected.id, 'wrong');
      return true;
    },
    D: () => {
      if (!proving || !selected) return false;
      if (guarded()) return true;
      const c = duplicateCandidate(view, selected.id);
      if (c) judge(selected.id, 'duplicate', c.answerId);
      else openAssign(selected.id);
      return true;
    },
    ArrowDown: () => {
      if (phase !== 'proving' || pending.length === 0 || !arrowsForInbox()) return false;
      const i = selected ? pending.indexOf(selected) : -1;
      select(pending[Math.min(pending.length - 1, i + 1)]?.id ?? null);
      return true;
    },
    ArrowUp: () => {
      if (phase !== 'proving' || pending.length === 0 || !arrowsForInbox()) return false;
      const i = selected ? pending.indexOf(selected) : 0;
      select(pending[Math.max(0, i - 1)]?.id ?? null);
      return true;
    },
    Z: () => trigger(actions.find((a) => a.group === 'undo')),
    // Nur abfangen, wenn die Leertaste den Timer schaltet; sonst scrollt die Seite wie gewohnt.
    Space: () => trigger(actions.find((a) => a.shortcut === 'Space')),
    N: () => trigger(actions.find((a) => a.primary === true)),
    '?': () => {
      setHelp(true);
      return true;
    },
    Esc: () => {
      if (!assignFor) return false;
      setAssignFor(null);
      return true;
    },
  });

  const done = view.phase === 'finished' || view.phase === 'aborted';
  if (done)
    return (
      <div className="mx-auto max-w-[100rem] px-4 sm:px-6">
        <Results view={view} />
      </div>
    );

  const o = view.round?.outcome;
  const undoHint =
    view.phase === 'round_resolution' && o?.reason === 'timeout' && view.undoAvailable > 0
      ? t('control.undoHintTimeout')
      : null;
  const column = 'grid min-w-0 content-start gap-4 lg:-mx-1 lg:min-h-0 lg:overflow-y-auto lg:px-1 lg:pb-4';
  return (
    <div
      ref={deskRef}
      className="mx-auto grid max-w-[100rem] gap-3 px-4 pt-3 pb-8 sm:px-6 lg:h-[calc(100dvh-var(--desk-top,0px))] lg:grid-rows-[auto_minmax(0,1fr)] lg:pb-0"
    >
      <PhaseBar
        view={view}
        onHelp={() => {
          setHelp(true);
        }}
      />
      <div className="grid gap-6 lg:min-h-0 lg:grid-cols-[15rem_minmax(0,1fr)_16.5rem] lg:gap-5 xl:grid-cols-[17rem_minmax(0,1fr)_18rem] 2xl:gap-8">
        <div data-desk-column className={cx(column, 'order-3 lg:order-1')}>
          <ControlSides view={view} connected={socket.presence.connected} run={run} />
        </div>
        <div data-desk-column className={cx(column, 'order-1 lg:order-2')}>
          <QuestionHead view={view} />
          {phase === 'bidding' ? (
            <BidDesk view={view} events={socket.events} run={run} isBusy={cmd.isBusy} entryRef={entryRef} />
          ) : null}
          {phase === 'proving' ? (
            <ProofDesk
              view={view}
              run={run}
              runAck={runAck}
              isBusy={cmd.isBusy}
              judge={judge}
              selected={selected}
              onSelect={select}
              autoMovedTo={autoMove.to}
              autoMoveCount={autoMove.a}
              assignFor={assignFor}
              onAssign={(id) => {
                if (id) openAssign(id);
                else setAssignFor(null);
              }}
              captureRef={captureRef}
            />
          ) : null}
          {phase === 'round_resolution' || phase === 'standings' ? <OutcomePanel view={view} /> : null}
          {phase === 'standings' ? <Ranking view={view} title={t('control.standings')} /> : null}
          <ControlSolutions
            view={view}
            selected={phase === 'proving' ? selected : null}
            onPick={pick}
            run={run}
          />
        </div>
        <div data-desk-column className={cx(column, 'order-2 gap-5 lg:order-3')}>
          <TimerPanel view={view} serverOffsetMs={socket.serverOffsetMs} />
          <ControlActions
            actions={actions}
            isBusy={(a) => cmd.isBusy(a.id)}
            onRun={trigger}
            undoHint={undoHint}
          />
          <ControlLog events={socket.events} view={view} />
        </div>
      </div>
      <ShortcutHelp open={help} onOpenChange={setHelp} />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o2) => {
          if (!o2) setConfirm(null);
        }}
        title={confirm ? t('control.confirm.title', { action: actionLabel(t, confirm) }) : ''}
        body={confirm ? t(`control.confirm.${confirm.id}`, { defaultValue: '' }) : ''}
        confirmLabel={confirm ? actionLabel(t, confirm) : ''}
        cancelLabel={t('common.cancel')}
        tone="danger"
        onConfirm={async () => {
          if (confirm) await perform(confirm);
          setConfirm(null);
        }}
      />
    </div>
  );
}
