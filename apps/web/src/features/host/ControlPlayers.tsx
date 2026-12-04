import type { HostView } from '@bidrix/game-engine';
import { ArrowRightToLine, Check, CirclePause, CirclePlay, UserX, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Avatar, ConfirmDialog, cx, IconButton } from '../../ui/index.ts';
import { ScoreAdjustDialog } from './ScoreAdjustDialog.tsx';

interface Props {
  view: HostView;
  connected: string[];
  run: (c: Command, key?: string) => Promise<boolean>;
}

const TURN_PHASES = new Set(['answering', 'answer_submitted', 'answer_review']);

export function ControlPlayers({ view, connected, run }: Props) {
  const { t } = useTranslation();
  const byId = new Map(view.players.map((p) => [p.id, p]));
  const order = view.round?.order ?? [];
  const players = [
    ...order.flatMap((id) => {
      const p = byId.get(id);
      return p && !p.removed ? [p] : [];
    }),
    ...view.players.filter((p) => !p.removed && !order.includes(p.id)),
  ];
  const active = view.round?.activePlayerId ?? null;
  const phase = view.phase;
  return (
    <section aria-labelledby="ctl-players-h" className="grid content-start gap-3">
      <h2 id="ctl-players-h" className="text-sm font-semibold">
        {t('control.players')}
      </h2>
      <ol className="grid gap-1.5">
        {players.map((p, i) => {
          const isActive = p.id === active && (TURN_PHASES.has(phase) || phase === 'player_select');
          const online = connected.includes(p.id);
          return (
            <li
              key={p.id}
              aria-label={p.name}
              aria-current={isActive ? 'true' : undefined}
              className={cx(
                'lx-plate grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1 px-2.5 py-2',
                isActive && 'border-2 border-accent',
                p.sittingOut && 'lx-state-pending opacity-75',
              )}
            >
              <Avatar seed={p.avatarSeed} name={p.name} size={32} />
              <span className="grid min-w-0">
                <span className="flex items-center gap-1.5 truncate font-medium">
                  <span className="lx-num font-mono text-xs text-faint">{i + 1}</span>
                  <span className="truncate">{p.name}</span>
                  {online ? null : (
                    <WifiOff
                      role="img"
                      aria-label={t('lobby.offline')}
                      className="size-3.5 shrink-0 text-warning"
                      strokeWidth={1.5}
                    />
                  )}
                </span>
                <span className="flex flex-wrap gap-x-2 text-xs text-muted">
                  {isActive ? (
                    <span className="font-semibold text-accent-ink">{t('control.active')}</span>
                  ) : null}
                  {p.sittingOut ? <span>{t('control.sittingOut')}</span> : null}
                  {phase === 'thinking' && p.thinkingDone ? (
                    <span className="inline-flex items-center gap-0.5 text-success">
                      <Check aria-hidden className="size-3" strokeWidth={2} />
                      {t('control.done')}
                    </span>
                  ) : null}
                </span>
              </span>
              <span className="lx-num font-display text-xl font-bold">
                <span className="sr-only">{t('control.points', { count: p.score })}</span>
                <span aria-hidden>{p.score}</span>
              </span>
              <span className="col-span-3 flex justify-end gap-0.5">
                {TURN_PHASES.has(phase) && !isActive && !p.sittingOut ? (
                  <IconButton
                    label={`${t('control.giveTurn')}: ${p.name}`}
                    icon={<ArrowRightToLine strokeWidth={1.5} />}
                    size="sm"
                    onClick={() => void run({ type: 'turn.switch', playerId: p.id }, `switch:${p.id}`)}
                  />
                ) : null}
                <IconButton
                  label={p.sittingOut ? t('control.sitIn') : t('control.sitOut')}
                  icon={p.sittingOut ? <CirclePlay strokeWidth={1.5} /> : <CirclePause strokeWidth={1.5} />}
                  size="sm"
                  onClick={() =>
                    void run(
                      { type: 'player.sitOut', playerId: p.id, sittingOut: !p.sittingOut },
                      `sit:${p.id}`,
                    )
                  }
                />
                <ScoreAdjustDialog
                  player={p}
                  onSubmit={(delta, reason) =>
                    run({ type: 'score.adjust', playerId: p.id, delta, reason }, `adjust:${p.id}`)
                  }
                />
                <ConfirmDialog
                  trigger={
                    <IconButton
                      label={t('lobby.remove')}
                      icon={<UserX strokeWidth={1.5} />}
                      size="sm"
                      tone="danger"
                    />
                  }
                  title={t('lobby.removeTitle', { name: p.name })}
                  body={t('lobby.removeBody')}
                  confirmLabel={t('lobby.remove')}
                  cancelLabel={t('common.cancel')}
                  tone="danger"
                  onConfirm={() => run({ type: 'player.remove', playerId: p.id }, `remove:${p.id}`)}
                />
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
