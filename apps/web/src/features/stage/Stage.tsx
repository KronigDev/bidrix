import type { PublicView } from '@bidrix/game-engine';
import { Pause, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { useTranslation } from 'react-i18next';
import type { ConnStatus } from '../../lib/socket.ts';
import { cx, Spinner } from '../../ui/index.ts';
import { useStageSound } from './sound.ts';
import { StageCanvas, StageFrame, StageHeader } from './StageBoard.tsx';
import { StageLobby, type StageRoom } from './StageLobby.tsx';
import {
  BiddingScene,
  IntroScene,
  MessageScene,
  PrepScene,
  ProvingScene,
  ResolutionScene,
  ThinkingScene,
} from './StageScenes.tsx';
import { StageSides } from './StageSides.tsx';
import { StageStandings } from './StageStandings.tsx';
import { StageWinner } from './StageWinner.tsx';
import {
  StageEnvContext,
  usePrefersReducedMotion,
  useShows,
  useSize,
  useStageEnv,
  type StageEnv,
} from './stageEnv.ts';
import type { StageOptions } from './stageOptions.ts';
import { isDenseBoard, sceneOf, type Scene } from './stageView.ts';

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

/** Szenen mit Seitenschiene rechts (Punkte, wer dran ist). Lobby, Stand und Ende zeigen die Seiten selbst. */
const WITH_RAIL: readonly Scene[] = ['prep', 'intro', 'thinking', 'bidding', 'proving', 'resolution'];

function SceneBody({ scene, view, room }: { scene: Scene; view: PublicView; room: StageRoom | null }) {
  const { t } = useTranslation();
  switch (scene) {
    case 'lobby':
      return <StageLobby view={view} room={room} />;
    case 'prep':
      return <PrepScene view={view} />;
    case 'intro':
      return <IntroScene view={view} />;
    case 'thinking':
      return <ThinkingScene view={view} />;
    case 'bidding':
      return <BiddingScene view={view} />;
    case 'proving':
      return <ProvingScene view={view} />;
    case 'resolution':
      return <ResolutionScene view={view} />;
    case 'standings':
      return view.results ? <StageStandings rows={view.results.rows} /> : null;
    case 'finished':
      return view.results ? <StageWinner results={view.results} /> : null;
    case 'aborted':
      return <MessageScene text={t('stage.aborted')} />;
  }
}

/**
 * Szenenwechsel (Phase, Runde) als Überblendung in 180 ms – reine Opazität, damit nichts den Spielablauf aufhält.
 * Auf der Leinwand liegen alte und neue Szene kurz übereinander; responsiv blendet nur die neue ein.
 */
function Scenes({ view, room }: { view: PublicView; room: StageRoom | null }) {
  const size = useSize();
  const { variant } = useStageEnv();
  const scene = sceneOf(view);
  const key = `${scene}:${view.gameId}:${String(view.roundNumber ?? 0)}:${String(view.roundRepeat)}`;
  const body = (
    <div data-testid="stage-scene" data-scene={scene} className={size('h-full', '')}>
      <SceneBody scene={scene} view={view} room={room} />
    </div>
  );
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

function Body({ view, room }: { view: PublicView; room: StageRoom | null }) {
  const shows = useShows();
  const size = useSize();
  const display = useStageEnv().variant === 'display';
  // Dichte Antworttafeln brauchen die Breite; wer beweist, steht im Beweis-Streifen bzw. im Ergebnis.
  const rail = WITH_RAIL.includes(sceneOf(view)) && shows('players') && !(display && isDenseBoard(view));
  if (!rail)
    return (
      <div className={size('flex min-h-0 flex-1 flex-col', '')}>
        <Scenes view={view} room={room} />
      </div>
    );
  return (
    <div
      className={cx(
        'grid min-h-0',
        size(
          cx(
            'flex-1 gap-8',
            // Lange Seitennamen (bis 40 Zeichen): breitere Leiste, damit mehr vom Namen lesbar bleibt.
            Math.max(...view.sides.map((x) => x.name.length)) > 18
              ? 'grid-cols-[minmax(0,1fr)_540px]'
              : 'grid-cols-[minmax(0,1fr)_440px]',
          ),
          'gap-3 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-5',
        ),
      )}
    >
      <div className={size('flex min-h-0 flex-col', '')}>
        <Scenes view={view} room={room} />
      </div>
      <StageSides view={view} />
    </div>
  );
}

function PausePlate({ dim }: { dim: boolean }) {
  const { t } = useTranslation();
  const size = useSize();
  return (
    <div
      className={cx(
        'pointer-events-none z-20 grid place-items-center',
        size('absolute inset-0', 'fixed inset-0'),
        dim && 'bg-[#14110F]/60',
      )}
    >
      <p
        role="status"
        className={cx(
          'lx-stage-panel inline-flex items-center font-display font-extrabold',
          size('h-[160px] gap-6 px-16 text-[80px]', 'h-16 gap-3 px-6 text-2xl'),
        )}
      >
        <Pause aria-hidden strokeWidth={2.5} className="size-[0.8em] text-accent-ink" />
        {t('stage.paused')}
      </p>
    </div>
  );
}

function ConnectionChip({ status }: { status: ConnStatus }) {
  const { t } = useTranslation();
  const size = useSize();
  if (status !== 'reconnecting' && status !== 'connecting') return null;
  return (
    <p
      role="status"
      className={cx(
        'inline-flex items-center rounded-sm bg-warning-soft font-semibold text-warning',
        size('h-14 gap-3 px-5 text-[24px]', 'absolute top-3 right-3 z-30 h-8 gap-2 px-3 text-xs'),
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
  const size = useSize();
  const sound = useStageSound(view);
  const label = sound.enabled ? t('stage.sound.disable') : t('stage.sound.enable');
  return (
    <button
      type="button"
      aria-label={sound.enabled ? label : undefined}
      onClick={sound.enabled ? sound.disable : sound.enable}
      className={cx(
        'lx-press lx-stage-panel inline-flex items-center font-semibold',
        size('h-14 gap-2 px-5 text-[24px]', 'h-11 gap-2 px-4 text-sm'),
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

/**
 * Bühne für Präsentation (OBS, Beamer, TV) und Zuschauer. Zeigt ausschließlich die öffentliche Projektion.
 * Immer dunkel (Raum mit gedimmtem Licht, Stream-Overlay); Orange nur als Bieterkarte und Akzent (DESIGN.md).
 */
export function Stage({ variant, view, status, serverOffsetMs, options, room, message }: StageProps) {
  const { t } = useTranslation();
  const reduced = usePrefersReducedMotion();
  const env: StageEnv = { variant, hide: options.hide, reduced, serverOffsetMs };
  const display = variant === 'display';
  const transparent = display && options.transparent;
  const showSound = display ? options.sound : true;

  const content = (
    <StageFrame>
      <StageHeader view={view} roomName={room?.name ?? null} />
      {message ? (
        <MessageScene text={message} />
      ) : !view ? (
        <MessageScene text={t('stage.loading')} />
      ) : (
        <Body view={view} room={room} />
      )}
      {!display && showSound ? (
        <div className="flex justify-end">
          <SoundToggle view={view} />
        </div>
      ) : null}
    </StageFrame>
  );

  return (
    <StageEnvContext value={env}>
      <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
        <div
          data-testid="stage-root"
          data-theme="dark"
          data-transparent={String(transparent)}
          data-motion={reduced ? 'reduced' : 'full'}
          className={cx('text-ink', display ? 'fixed inset-0' : 'min-h-dvh', !transparent && 'bg-bg')}
        >
          {display ? (
            <StageCanvas zoom={options.scale}>
              {content}
              {view?.phase === 'paused' ? <PausePlate dim={!transparent} /> : null}
              {/* Verbindung und Ton teilen sich die Ecke unten rechts, nebeneinander statt übereinander. */}
              <div
                data-testid="stage-corner"
                className="absolute right-24 bottom-[60px] z-30 flex items-center gap-4"
              >
                <ConnectionChip status={status} />
                {showSound ? <SoundToggle view={view} /> : null}
              </div>
            </StageCanvas>
          ) : (
            <>
              {content}
              {view?.phase === 'paused' ? <PausePlate dim /> : null}
              <ConnectionChip status={status} />
            </>
          )}
        </div>
      </MotionConfig>
    </StageEnvContext>
  );
}
