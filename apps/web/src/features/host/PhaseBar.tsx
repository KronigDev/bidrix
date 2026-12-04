import type { HostView, Phase } from '@bidrix/game-engine';
import { Check, Keyboard, Pause } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, cx, IconButton } from '../../ui/index.ts';
import { currentQuestion, shownPhase } from './actions.ts';

/** Schritte einer Runde; `round_prep` gehört zur Einführung. */
const STEPS = ['round_intro', 'thinking', 'bidding', 'proving', 'round_resolution', 'standings'] as const;
const STEP_OF: Partial<Record<Phase, (typeof STEPS)[number]>> = {
  round_prep: 'round_intro',
  round_intro: 'round_intro',
  thinking: 'thinking',
  bidding: 'bidding',
  proving: 'proving',
  round_resolution: 'round_resolution',
  standings: 'standings',
};

export function PhaseBar({ view, onHelp }: { view: HostView; onHelp: () => void }) {
  const { t } = useTranslation();
  const paused = view.phase === 'paused';
  const shown = shownPhase(view);
  const step = STEP_OF[shown];
  const current = step ? STEPS.indexOf(step) : -1;
  const total = Math.min(view.config.rounds, view.questions.length);
  const category = currentQuestion(view)?.category;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
      {view.round ? (
        <span className="lx-num text-sm font-semibold">
          {view.round.tiebreak
            ? t('control.tiebreak')
            : t('control.round', { n: view.round.index + 1, total })}
          {view.round.repeats > 0 ? (
            <span className="font-normal text-muted">
              {' '}
              · {t('control.repeat', { count: view.round.repeats })}
            </span>
          ) : null}
        </span>
      ) : null}
      {category && shown !== 'round_prep' ? <Badge>{category}</Badge> : null}
      {current >= 0 ? (
        <ol aria-label={t('control.phaseRail')} className="flex flex-wrap items-center gap-1">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={i === current ? 'step' : undefined}
              className={cx(
                'inline-flex h-7 items-center gap-1 rounded-sm border px-2 text-xs font-medium',
                i < current && 'border-line bg-surface-2 text-muted',
                i === current && 'border-transparent bg-ink text-bg',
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
      {paused ? (
        <Badge tone="warning" icon={<Pause aria-hidden strokeWidth={2} />}>
          {t('control.phase.paused')}
        </Badge>
      ) : null}
      <span className="ml-auto">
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
