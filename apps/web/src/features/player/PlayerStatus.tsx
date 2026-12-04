import type { Phase, PlayerView, PublicAttempt } from '@bidrix/game-engine';
import {
  Check,
  CircleDashed,
  Hourglass,
  LogOut,
  Pause,
  Repeat2,
  SkipForward,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConnStatus } from '../../lib/socket.ts';
import { cx, IconButton, Timer } from '../../ui/index.ts';

export const TURN_PHASES: readonly Phase[] = ['answering', 'answer_submitted', 'answer_review'];

/** Phase für die Darstellung: Pausen zeigen den Inhalt der unterbrochenen Phase. */
export function effectivePhase(view: PlayerView): Phase {
  return view.phase === 'paused' ? (view.pausedFrom ?? 'paused') : view.phase;
}

interface HeaderProps {
  view: PlayerView;
  roomName: string;
  status: ConnStatus;
  serverOffsetMs: number;
  onLeave: () => void;
}

/** Kopf: Runde, Phase, Timer, eigene Punkte, Verbindung, Verlassen. Bleibt oben haften. */
export function PlayerHeader({ view, roomName, status, serverOffsetMs, onLeave }: HeaderProps) {
  const { t } = useTranslation();
  const me = view.players.find((p) => p.id === view.me.playerId);
  const live = status === 'live';
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 pr-1 pl-4">
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">
            {view.roundNumber !== null
              ? t('player.round', { n: view.roundNumber, total: view.totalRounds })
              : roomName}
            {view.tiebreak ? <span className="font-normal text-muted"> · {t('player.tiebreak')}</span> : null}
          </p>
          <p className="truncate text-xs text-muted">
            {view.phase === 'paused' ? (
              <span className="inline-flex items-center gap-1 font-medium text-warning">
                <Pause aria-hidden strokeWidth={1.5} className="size-3" />
                {t('player.phase.paused')}
              </span>
            ) : (
              t(`player.phase.${view.phase}`)
            )}
          </p>
        </div>
        {view.timer ? (
          <Timer
            timer={view.timer}
            serverOffsetMs={serverOffsetMs}
            label={t(`player.timer.${view.timer.kind}`)}
            announce={(n) => t('player.timer.announce', { n })}
            className="text-xl"
          />
        ) : null}
        {me ? (
          <p className="grid shrink-0 justify-items-end leading-none">
            <span className="sr-only">{`${t('player.score')}: ${String(me.score)}`}</span>
            <span aria-hidden className="lx-num font-display text-xl font-semibold">
              {me.score}
            </span>
            <span aria-hidden className="text-[0.6875rem] text-faint">
              {t('player.pointsShort')}
            </span>
          </p>
        ) : null}
        <span
          role="img"
          aria-label={live ? t('player.connected') : t(`realtime.${status}`)}
          title={live ? t('player.connected') : t(`realtime.${status}`)}
          className={cx('grid size-8 shrink-0 place-items-center', live ? 'text-success' : 'text-warning')}
        >
          {live ? (
            <Wifi aria-hidden strokeWidth={1.5} className="size-4" />
          ) : (
            <WifiOff aria-hidden strokeWidth={1.5} className="size-4" />
          )}
        </span>
        <IconButton
          label={t('player.leave.button')}
          icon={<LogOut strokeWidth={1.5} />}
          onClick={onLeave}
          className="size-11"
        />
      </div>
    </header>
  );
}

/** Zustand „Du bist dran“: Tafelfläche oben; sonst eine ruhige Zeile mit dem aktiven Spieler. */
export function TurnBanner({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  if (!TURN_PHASES.includes(phase) || view.activePlayerId === null) return null;
  const mine = view.activePlayerId === view.me.playerId;
  if (mine) {
    return (
      <div className="lx-board bg-board text-board-ink">
        <div className="mx-auto max-w-2xl px-4 py-4">
          <p className="font-display text-2xl font-semibold">{t('player.turn.mine')}</p>
          <p className="mt-1 text-sm text-board-muted">
            {view.me.canAnswer ? t('player.turn.mineHint') : t('player.turn.reviewing')}
          </p>
        </div>
      </div>
    );
  }
  const name = view.players.find((p) => p.id === view.activePlayerId)?.name ?? '';
  return (
    <div className="border-b border-line bg-surface">
      <p className="mx-auto max-w-2xl px-4 py-2.5 text-sm font-medium">{t('player.turn.other', { name })}</p>
    </div>
  );
}

const VERDICT_ICON: Record<PublicAttempt['verdict'], ReactNode> = {
  pending: <Hourglass strokeWidth={1.5} />,
  correct: <Check strokeWidth={2} />,
  wrong: <X strokeWidth={2} />,
  duplicate: <Repeat2 strokeWidth={1.5} />,
  pass: <SkipForward strokeWidth={1.5} />,
  timeout: <CircleDashed strokeWidth={1.5} />,
};

const VERDICT_TONE: Record<PublicAttempt['verdict'], string> = {
  pending: 'text-muted border-dashed',
  correct: 'text-success',
  wrong: 'text-danger',
  duplicate: 'text-warning lx-state-conflict',
  pass: 'text-muted',
  timeout: 'text-muted',
};

/** Letzter Versuch der Runde – Status der eigenen Antwort bzw. was zuletzt passiert ist. */
export function AttemptLine({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const a = view.lastAttempt;
  if (!a) return null;
  const mine = a.playerId === view.me.playerId;
  const name = view.players.find((p) => p.id === a.playerId)?.name ?? '';
  const label = mine ? t(`player.attempt.mine.${a.verdict}`) : t(`player.attempt.${a.verdict}`, { name });
  const text = a.answerText ?? a.text;
  return (
    <p
      role="status"
      className={cx(
        'lx-plate flex items-center gap-2 px-3 py-2 text-sm font-medium [&>svg]:size-4 [&>svg]:shrink-0',
        VERDICT_TONE[a.verdict],
      )}
    >
      {VERDICT_ICON[a.verdict]}
      <span className="min-w-0 text-ink">
        {label}
        {text ? (
          <span className="font-normal text-muted"> – {t('player.attempt.quoted', { text })}</span>
        ) : null}
      </span>
    </p>
  );
}
