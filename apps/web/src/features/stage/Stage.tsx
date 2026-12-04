import type { Phase, PublicView } from '@bidrix/game-engine';
import { Pause, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConnStatus } from '../../lib/socket.ts';
import { cx, Spinner } from '../../ui/index.ts';
import { useStageSound } from './sound.ts';
import { StageBoard, StageCanvas, StageHeader } from './StageBoard.tsx';
import { StageLobby, type StageRoom } from './StageLobby.tsx';
import { AnswerScene, QuestionScene, StageRail } from './StageScenes.tsx';
import { StageStandings } from './StageStandings.tsx';
import { StageWinner } from './StageWinner.tsx';
import { StageEnvContext, usePrefersReducedMotion, useStageEnv, type StageEnv } from './stageEnv.ts';
import type { StageOptions } from './stageOptions.ts';

type Scene = 'lobby' | 'prep' | 'question' | 'answers' | 'standings' | 'finished' | 'aborted';

function sceneOf(phase: Phase | null): Scene {
  switch (phase) {
    case 'lobby':
    case null:
      return 'lobby';
    case 'round_prep':
      return 'prep';
    case 'round_intro':
    case 'thinking':
    case 'thinking_done':
      return 'question';
    case 'standings':
      return 'standings';
    case 'finished':
      return 'finished';
    case 'aborted':
      return 'aborted';
    default:
      return 'answers';
  }
}

export interface StageProps {
  variant: 'display' | 'watch';
  view: PublicView | null;
  status: ConnStatus;
  serverOffsetMs: number;
  options: StageOptions;
  room: StageRoom | null;
  /** Fester Hinweis statt Spielstand (ungültiger Link, Raum geschlossen …). */
  message?: string | null;
}

function Centered({ children }: { children: ReactNode }) {
  const { variant } = useStageEnv();
  return (
    <div
      className={cx(
        'grid h-full place-items-center text-center font-display font-semibold text-balance',
        variant === 'display' ? 'text-[52px]' : 'py-16 text-2xl',
      )}
    >
      {children}
    </div>
  );
}

function SceneBody({ scene, view, room }: { scene: Scene; view: PublicView; room: StageRoom | null }) {
  const { t } = useTranslation();
  switch (scene) {
    case 'lobby':
      return <StageLobby room={room} players={view.players} />;
    case 'prep':
      return <Centered>{t('stage.prep')}</Centered>;
    case 'question':
      return <QuestionScene view={view} />;
    case 'answers':
      return <AnswerScene view={view} />;
    case 'standings':
      return view.results ? <StageStandings ranking={view.results.ranking} /> : null;
    case 'finished':
      return view.results ? <StageWinner results={view.results} /> : null;
    case 'aborted':
      return <Centered>{t('stage.aborted')}</Centered>;
  }
}

/**
 * Szenenwechsel (Runde, Phase) als Überblendung in 180 ms – reine Opazität, damit nichts den Spielablauf aufhält.
 * Auf der Leinwand liegen alte und neue Szene übereinander; responsiv blendet nur die neue ein.
 */
function Scenes({ view, room }: { view: PublicView; room: StageRoom | null }) {
  const { variant } = useStageEnv();
  const scene = sceneOf(view.phase === 'paused' ? view.pausedFrom : view.phase);
  const key = `${scene}:${view.gameId}:${String(view.roundNumber ?? 0)}`;
  const body = <SceneBody scene={scene} view={view} room={room} />;
  if (variant === 'watch')
    return (
      <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
        {body}
      </motion.div>
    );
  return (
    <div className="relative min-h-0 flex-1">
      <AnimatePresence initial={false}>
        <motion.div
          key={key}
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'linear' }}
        >
          {body}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function PausePlate() {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const display = variant === 'display';
  return (
    <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-board/70">
      <p
        role="status"
        className={cx(
          'lx-plate inline-flex items-center border-white font-display font-semibold text-ink',
          display ? 'h-[120px] gap-5 px-12 text-[56px]' : 'h-16 gap-3 px-6 text-2xl',
        )}
      >
        <Pause aria-hidden strokeWidth={2} className="size-[0.9em] text-accent-ink" />
        {t('stage.paused')}
      </p>
    </div>
  );
}

function ConnectionChip({ status }: { status: ConnStatus }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  if (status !== 'reconnecting' && status !== 'connecting') return null;
  return (
    <p
      role="status"
      className={cx(
        'absolute z-30 inline-flex items-center rounded-sm bg-warning-soft font-medium text-warning',
        variant === 'display'
          ? 'top-12 right-12 h-12 gap-3 px-5 text-[20px]'
          : 'top-3 right-3 h-8 gap-2 px-3 text-xs',
      )}
    >
      {status === 'reconnecting' ? (
        <WifiOff aria-hidden className="size-[1.1em]" strokeWidth={1.75} />
      ) : (
        <Spinner />
      )}
      {t(`realtime.${status}`)}
    </p>
  );
}

function SoundToggle({ view }: { view: PublicView | null }) {
  const { t } = useTranslation();
  const { variant } = useStageEnv();
  const sound = useStageSound(view);
  const display = variant === 'display';
  const label = sound.enabled ? t('stage.sound.disable') : t('stage.sound.enable');
  return (
    <button
      type="button"
      aria-label={sound.enabled ? label : undefined}
      onClick={sound.enabled ? sound.disable : sound.enable}
      className={cx(
        'lx-press inline-flex items-center rounded-sm bg-white font-semibold text-ink',
        'focus-visible:outline-white',
        display ? 'absolute right-12 bottom-12 z-30 h-12 gap-2 px-4 text-[18px]' : 'h-9 gap-2 px-3 text-sm',
        sound.enabled && 'opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100',
      )}
    >
      {sound.enabled ? (
        <Volume2 aria-hidden className="size-[1.2em]" strokeWidth={1.75} />
      ) : (
        <VolumeX aria-hidden className="size-[1.2em]" strokeWidth={1.75} />
      )}
      {sound.enabled ? null : label}
    </button>
  );
}

/** Bühne für Präsentation (OBS, Beamer, TV) und Zuschauer. Zeigt ausschließlich die öffentliche Projektion. */
export function Stage({ variant, view, status, serverOffsetMs, options, room, message }: StageProps) {
  const { t } = useTranslation();
  const reduced = usePrefersReducedMotion();
  const env: StageEnv = { variant, hide: options.hide, reduced, serverOffsetMs };
  const display = variant === 'display';
  const scene = view ? sceneOf(view.phase === 'paused' ? view.pausedFrom : view.phase) : null;
  const withRail = view && (scene === 'question' || scene === 'answers');
  const showSound = display ? options.sound : true;

  const board = (
    <StageBoard>
      <StageHeader view={view} roomName={room?.name ?? null} />
      {message ? (
        <Centered>{message}</Centered>
      ) : !view ? (
        <Centered>
          <span className="inline-flex items-center gap-4">
            <Spinner className="size-[0.8em]" />
            {t('stage.loading')}
          </span>
        </Centered>
      ) : withRail ? (
        <div
          className={cx(
            'grid min-h-0 flex-1',
            display
              ? 'grid-cols-[minmax(0,1fr)_460px] gap-14'
              : 'gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8',
          )}
        >
          <div className={cx(display && 'flex min-h-0 flex-col')}>
            <Scenes view={view} room={room} />
          </div>
          <StageRail view={view} timer={scene === 'answers'} />
        </div>
      ) : (
        <Scenes view={view} room={room} />
      )}
      {view?.phase === 'paused' ? <PausePlate /> : null}
      <ConnectionChip status={status} />
      {!display && showSound ? (
        <div className="flex justify-end">
          <SoundToggle view={view} />
        </div>
      ) : null}
    </StageBoard>
  );

  return (
    <StageEnvContext value={env}>
      <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
        <div
          data-testid="stage-root"
          data-theme="light"
          data-transparent={String(display && options.transparent)}
          data-motion={reduced ? 'reduced' : 'full'}
          className={cx(
            'text-ink',
            display ? 'fixed inset-0' : 'min-h-dvh p-3',
            display && options.transparent ? 'bg-transparent' : 'bg-[#0B0D10]',
          )}
        >
          {display ? (
            <StageCanvas zoom={options.scale}>
              {board}
              {showSound ? <SoundToggle view={view} /> : null}
            </StageCanvas>
          ) : (
            board
          )}
        </div>
      </MotionConfig>
    </StageEnvContext>
  );
}
