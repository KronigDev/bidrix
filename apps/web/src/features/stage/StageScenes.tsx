import type { PublicAttempt, PublicPlayer, PublicView } from '@bidrix/game-engine';
import { Check, Clock, Copy, Hourglass, SkipForward, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cx, Timer } from '../../ui/index.ts';
import { StagePlayers } from './StagePlayers.tsx';
import { StageSlots } from './StageSlots.tsx';
import { useShows, useStageEnv } from './stageEnv.ts';

export function StageTimer({ view, size }: { view: PublicView; size: 'hero' | 'rail' }) {
  const { t } = useTranslation();
  const { variant, serverOffsetMs } = useStageEnv();
  if (!view.timer) return null;
  const display = variant === 'display';
  return (
    <div
      className={cx(
        'lx-plate grid place-items-center border-white text-ink',
        size === 'hero'
          ? display
            ? 'h-[260px] w-[560px]'
            : 'h-28 w-full max-w-sm'
          : display
            ? 'h-[168px]'
            : 'h-20',
      )}
    >
      <Timer
        timer={view.timer}
        serverOffsetMs={serverOffsetMs}
        label={t('stage.timer')}
        announce={(n) => t('stage.secondsLeft', { n })}
        className={
          size === 'hero'
            ? display
              ? 'text-[184px] leading-none'
              : 'text-6xl'
            : display
              ? 'text-[112px] leading-none'
              : 'text-4xl'
        }
      />
    </div>
  );
}

/** Rechte Schiene der Tafel: Timer (beim Antworten) und Spieler. Bleibt über Szenenwechsel stehen. */
export function StageRail({ view, timer }: { view: PublicView; timer: boolean }) {
  const shows = useShows();
  const { variant } = useStageEnv();
  const thinking =
    view.phase === 'thinking' || view.phase === 'thinking_done' || view.pausedFrom === 'thinking';
  return (
    <aside className={cx('grid min-h-0 content-start', variant === 'display' ? 'gap-6' : 'gap-3')}>
      {timer && shows('timer') ? <StageTimer view={view} size="rail" /> : null}
      {shows('players') ? <StagePlayers players={view.players} showDone={thinking} /> : null}
    </aside>
  );
}

function Prompt({ view, size }: { view: PublicView; size: 'hero' | 'compact' }) {
  const { variant } = useStageEnv();
  const shows = useShows();
  const q = view.question;
  if (!q || !shows('question')) return null;
  const display = variant === 'display';
  return (
    <div className={cx('grid', display ? 'gap-4' : 'gap-2')}>
      <h1
        className={cx(
          'font-display font-semibold text-balance',
          size === 'hero'
            ? display
              ? 'text-[72px] leading-[1.08]'
              : 'text-2xl leading-tight md:text-4xl'
            : display
              ? q.prompt.length > 70
                ? 'line-clamp-3 text-[36px] leading-[1.12]'
                : 'line-clamp-2 text-[44px] leading-[1.12]'
              : 'text-xl leading-tight md:text-2xl',
        )}
      >
        {q.prompt}
      </h1>
      {size === 'hero' && q.description ? (
        <p
          className={cx('max-w-[60ch] text-board-muted', display ? 'text-[30px] leading-snug' : 'text-base')}
        >
          {q.description}
        </p>
      ) : null}
    </div>
  );
}

function SourceLine({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const q = view.question;
  if (!q || (!q.source && !q.asOf)) return null;
  const parts = [
    q.source ? t('stage.source', { source: q.source }) : null,
    q.asOf ? t('stage.asOf', { date: q.asOf }) : null,
  ];
  return (
    <p className={cx('text-board-muted', variant === 'display' ? 'text-[20px]' : 'text-xs')}>
      {parts.filter(Boolean).join(' · ')}
    </p>
  );
}

/** Rundenauftakt und Überlegen: Frage groß, beim Überlegen ein großer Timer darunter. */
export function QuestionScene({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const shows = useShows();
  const display = variant === 'display';
  const phase = view.phase === 'paused' ? view.pausedFrom : view.phase;
  return (
    <section className={cx('grid content-center', display ? 'h-full gap-14' : 'gap-6')}>
      <Prompt view={view} size="hero" />
      {phase === 'thinking' && shows('timer') ? <StageTimer view={view} size="hero" /> : null}
      {phase === 'thinking_done' ? (
        <p className={cx('font-display font-semibold', display ? 'text-[44px]' : 'text-xl')}>
          {t('stage.thinkingDone')}
        </p>
      ) : null}
      <SourceLine view={view} />
    </section>
  );
}

const ATTEMPT_ICON: Record<PublicAttempt['verdict'], ReactNode> = {
  pending: <Hourglass aria-hidden strokeWidth={2} />,
  correct: <Check aria-hidden strokeWidth={2.5} />,
  wrong: <X aria-hidden strokeWidth={2.5} />,
  duplicate: <Copy aria-hidden strokeWidth={2} />,
  pass: <SkipForward aria-hidden strokeWidth={2} />,
  timeout: <Clock aria-hidden strokeWidth={2} />,
};

const ATTEMPT_TONE: Record<PublicAttempt['verdict'], string> = {
  pending: 'text-muted',
  correct: 'text-success',
  wrong: 'text-danger',
  duplicate: 'text-warning',
  pass: 'text-muted',
  timeout: 'text-danger',
};

/** Statuszeile unter der Tafel: letzter Versuch oder warum die Runde endete. Live-Region für Screenreader. */
function StatusLine({ view, players }: { view: PublicView; players: PublicPlayer[] }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  const phase = view.phase === 'paused' ? view.pausedFrom : view.phase;
  let content: ReactNode = null;
  if (phase === 'round_resolution' && view.roundEndReason) {
    content = <span className="font-semibold">{t(`stage.reason.${view.roundEndReason}`)}</span>;
  } else if (view.lastAttempt) {
    const a = view.lastAttempt;
    const name = players.find((p) => p.id === a.playerId)?.name ?? '';
    const said = a.verdict === 'correct' ? (a.answerText ?? a.text) : a.text;
    content = (
      <>
        <span className={cx('shrink-0 [&>svg]:size-[1.1em]', ATTEMPT_TONE[a.verdict])}>
          {ATTEMPT_ICON[a.verdict]}
        </span>
        <span className="font-semibold">{t(`stage.attempt.${a.verdict}`, { name })}</span>
        {said ? <span className="min-w-0 truncate text-muted">„{said}“</span> : null}
      </>
    );
  }
  return (
    <div aria-live="polite" className={cx(display ? 'h-[72px]' : 'min-h-11')}>
      {content ? (
        <p
          className={cx(
            'lx-plate inline-flex max-w-full items-center border-white text-ink',
            display ? 'h-[72px] gap-4 px-6 text-[28px]' : 'min-h-11 gap-2 px-3 text-sm md:text-base',
          )}
        >
          {content}
        </p>
      ) : null}
    </div>
  );
}

/** Antworten und Auflösung: Frage kompakt, darunter die Tafel mit Steckplätzen, unten die Statuszeile. */
export function AnswerScene({ view }: { view: PublicView }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  const revealed = view.revealed.length;
  const total = view.question?.answerCount ?? null;
  return (
    <section
      className={cx('grid min-h-0', display ? 'h-full grid-rows-[auto_minmax(0,1fr)_auto] gap-7' : 'gap-4')}
    >
      <div className={cx('grid', display ? 'gap-3' : 'gap-1')}>
        <Prompt view={view} size="compact" />
        <p className={cx('lx-num font-medium text-board-muted', display ? 'text-[22px]' : 'text-sm')}>
          {total !== null
            ? t('stage.revealedCount', { revealed, total })
            : revealed === 0
              ? t('stage.noneYet')
              : t('stage.revealedOnly', { count: revealed })}
        </p>
      </div>
      <StageSlots view={view} />
      <StatusLine view={view} players={view.players} />
    </section>
  );
}
