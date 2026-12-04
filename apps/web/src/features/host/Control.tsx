import type { HostView } from '@bidrix/game-engine';
import { Trophy } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useShortcuts } from '../../lib/shortcuts.ts';
import type { GameSocketApi } from '../../lib/socket.ts';
import { Avatar, buttonClass, ConfirmDialog, cx } from '../../ui/index.ts';
import { availableActions, pendingAttempt, type ControlAction } from './actions.ts';
import { ControlActions, MobileActionBar } from './ControlActions.tsx';
import { ControlLog } from './ControlLog.tsx';
import { ControlPlayers } from './ControlPlayers.tsx';
import { ControlQuestion } from './ControlQuestion.tsx';
import type { RoomInfo } from './InvitePanel.tsx';
import { PhaseBar } from './PhaseBar.tsx';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import type { useCommand } from './useCommand.ts';

interface Props {
  room: RoomInfo;
  view: HostView;
  socket: GameSocketApi<HostView>;
  cmd: ReturnType<typeof useCommand>;
}

const keyOf = (a: ControlAction) => (a.group === 'judge' ? 'judge' : a.id);

function Results({ view }: { view: HostView }) {
  const { t } = useTranslation();
  if (view.phase === 'aborted') return <p className="py-10 text-center text-muted">{t('control.aborted')}</p>;
  return (
    <section aria-labelledby="ctl-res-h" className="mx-auto grid w-full max-w-2xl gap-4 py-6">
      <h2 id="ctl-res-h" className="flex items-center gap-2 font-display text-2xl font-bold">
        <Trophy aria-hidden className="size-6 text-accent-ink" strokeWidth={1.5} />
        {t('control.results')}
      </h2>
      <ol className="grid gap-1.5">
        {view.results.ranking.map((row) => (
          <li
            key={row.playerId}
            className={cx(
              'lx-plate flex items-center gap-3 px-3 py-2.5',
              row.place === 1 && 'border-2 border-accent',
            )}
          >
            <span className="lx-num w-16 font-display text-lg font-bold">{row.place}.</span>
            <Avatar seed={row.avatarSeed} name={row.name} size={32} />
            <span className="flex-1 truncate font-medium">{row.name}</span>
            <span className="lx-num font-display text-xl font-bold">
              {t('control.points', { count: row.score })}
            </span>
          </li>
        ))}
      </ol>
      <Link to="/app" className={cx(buttonClass('secondary', 'md'), 'justify-self-start')}>
        {t('control.toOverview')}
      </Link>
    </section>
  );
}

export function Control({ view, socket, cmd }: Props) {
  const { t } = useTranslation();
  const actions = availableActions(view);
  const [selected, setSelected] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [confirm, setConfirm] = useState<ControlAction | null>(null);
  // Sperre je Versuch: solange das Urteil unterwegs ist („in flight“, `until` = ∞) und danach bis einschließlich der
  // bestätigten Version. Erst ein neuerer Stand mit demselben offenen Versuch (nach „Rückgängig“) gibt ihn wieder frei.
  const judging = useRef<{ attemptId: string; until: number } | null>(null);

  const perform = async (a: ControlAction): Promise<boolean> => {
    if (a.group === 'judge') {
      const attempt = pendingAttempt(view);
      if (!attempt) return false;
      const lock = judging.current;
      if (lock?.attemptId === attempt.id && view.version <= lock.until) return false;
      judging.current = { attemptId: attempt.id, until: Number.POSITIVE_INFINITY };
      const ack = await cmd.runAck(a.command, 'judge');
      if (ack === null) {
        judging.current = lock;
        return false;
      }
      judging.current = ack.ok ? { attemptId: attempt.id, until: ack.version } : null;
      return ack.ok;
    }
    return cmd.run(a.command, keyOf(a));
  };
  /** Löst eine Aktion aus; `false`, wenn es keine (aktive) gibt – das Kürzel behält dann seine Standardwirkung. */
  const trigger = (a: ControlAction | undefined): boolean => {
    if (!a || a.disabled) return false;
    if (a.confirm) setConfirm(a);
    else void perform(a);
    return true;
  };
  const find = (pred: (a: ControlAction) => boolean) => actions.find(pred);
  const accept = (answerId: string) => {
    trigger({
      id: 'judge.correct',
      command: { type: 'answer.judge', verdict: 'correct', answerId },
      labelKey: '',
      tone: 'primary',
      group: 'judge',
    });
  };

  useShortcuts({
    Enter: () => trigger(find((a) => a.id === 'judge.correct')),
    F: () => trigger(find((a) => a.id === 'judge.wrong')),
    D: () => trigger(find((a) => a.id === 'judge.duplicate')),
    // Nur abfangen, wenn die Leertaste den Timer schaltet; sonst scrollt die Seite wie gewohnt.
    Space: () => trigger(find((a) => a.shortcut === 'Space')),
    N: () => trigger(find((a) => a.primary === true && a.shortcut === 'N')),
    U: () => trigger(find((a) => a.group === 'undo')),
    R: () => {
      if (view.phase !== 'round_resolution' || !selected) return false;
      if (view.round?.reveals.some((x) => x.answerId === selected)) return false;
      void cmd.run({ type: 'reveal.one', answerId: selected }, `reveal:${selected}`);
      return true;
    },
    '?': () => {
      setHelp(true);
      return true;
    },
    Esc: () => {
      setSelected(null);
      return true;
    },
  });

  const done = view.phase === 'finished' || view.phase === 'aborted';
  return (
    <div className="mx-auto grid max-w-[100rem] gap-5 px-4 pt-4 pb-28 sm:px-6 lg:pb-10">
      <PhaseBar
        view={view}
        serverOffsetMs={socket.serverOffsetMs}
        onHelp={() => {
          setHelp(true);
        }}
      />
      {done ? (
        <Results view={view} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)_17rem] lg:gap-6 2xl:grid-cols-[20rem_minmax(0,1fr)_20rem] 2xl:gap-10">
          <div className="order-2 lg:order-1">
            <ControlPlayers view={view} connected={socket.presence.connected} run={cmd.run} />
          </div>
          <div className="order-1 lg:order-2">
            <ControlQuestion
              view={view}
              selected={selected}
              onSelect={setSelected}
              onAccept={accept}
              run={cmd.run}
            />
          </div>
          <div className="order-3 grid content-start gap-8">
            <ControlActions actions={actions} isBusy={(a) => cmd.isBusy(keyOf(a))} onRun={trigger} />
            <ControlLog events={socket.events} view={view} />
          </div>
        </div>
      )}
      {done ? null : (
        <MobileActionBar actions={actions} isBusy={(a) => cmd.isBusy(keyOf(a))} onRun={trigger} />
      )}
      <ShortcutHelp open={help} onOpenChange={setHelp} />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => {
          if (!o) setConfirm(null);
        }}
        title={
          confirm ? t('control.confirm.title', { action: t(confirm.labelKey, confirm.labelArgs ?? {}) }) : ''
        }
        body={confirm ? t(`control.confirm.${confirm.id}`, { defaultValue: '' }) : ''}
        confirmLabel={confirm ? t(confirm.labelKey, confirm.labelArgs ?? {}) : ''}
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
