import type { HostView, Phase } from '@bidrix/game-engine';
import { Check, Keyboard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, cx, IconButton, Timer } from '../../ui/index.ts';

/** Schritte einer Runde; Zwischenphasen werden auf ihren Schritt abgebildet. */
const STEPS = ['round_intro', 'thinking', 'answering', 'round_resolution', 'standings'] as const;
const STEP_OF: Partial<Record<Phase, (typeof STEPS)[number]>> = {
  round_prep: 'round_intro',
  round_intro: 'round_intro',
  thinking: 'thinking',
  thinking_done: 'thinking',
  player_select: 'answering',
  answering: 'answering',
  answer_submitted: 'answering',
  answer_review: 'answering',
  round_resolution: 'round_resolution',
  standings: 'standings',
};

export function PhaseBar({
  view,
  serverOffsetMs,
  onHelp,
}: {
  view: HostView;
  serverOffsetMs: number;
  onHelp: () => void;
}) {
  const { t } = useTranslation();
  const paused = view.phase === 'paused';
  const shown = paused ? (view.paused?.resumePhase ?? view.phase) : view.phase;
  const step = STEP_OF[shown];
  const current = step ? STEPS.indexOf(step) : -1;
  const roundNo = view.round ? view.round.index + 1 : view.roundsPlayed;
  const category = view.round ? view.questions[view.round.questionIndex]?.category : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line pb-4">
      {view.round ? (
        <span className="lx-num text-sm font-medium">
          {view.round.tiebreak
            ? t('control.tiebreak')
            : t('control.round', { n: roundNo, total: view.config.rounds })}
        </span>
      ) : null}
      {category ? <Badge>{category}</Badge> : null}
      {current >= 0 ? (
        <ol aria-label={t('control.phaseRail')} className="flex flex-wrap items-center gap-1">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={i === current ? 'step' : undefined}
              className={cx(
                'inline-flex h-7 items-center gap-1 rounded-sm border px-2 text-xs font-medium',
                i < current && 'border-line bg-surface-2 text-muted',
                i === current && 'border-board bg-board text-board-ink',
                i > current && 'lx-state-pending text-muted',
              )}
            >
              {i < current ? <Check aria-hidden className="size-3.5" strokeWidth={2} /> : null}
              {t(`control.phase.${s}`)}
            </li>
          ))}
        </ol>
      ) : (
        <Badge tone="accent">{t(`control.phase.${shown}`)}</Badge>
      )}
      {paused ? <Badge tone="warning">{t('control.phase.paused')}</Badge> : null}
      <span className="ml-auto flex items-center gap-3">
        {view.timer ? (
          view.timer.durationMs === null ? (
            <span className="text-sm text-muted">{t('control.unlimited')}</span>
          ) : (
            <Timer
              timer={view.timer}
              serverOffsetMs={serverOffsetMs}
              label={t('control.timer')}
              className="min-w-[6ch] rounded-sm bg-board px-4 py-1 text-center font-display text-4xl font-bold text-board-ink"
            />
          )
        ) : null}
        <IconButton
          label={t('control.help')}
          icon={<Keyboard strokeWidth={1.5} />}
          size="sm"
          onClick={onHelp}
        />
      </span>
    </div>
  );
}
