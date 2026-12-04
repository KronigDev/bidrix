import type { Phase, PlayerView, PublicSide } from '@bidrix/game-engine';
import { Gavel, LogOut, Pause, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConnStatus } from '../../lib/socket.ts';
import { cx, formatClock, IconButton, remainingOf, TeamChip, type TimerLike } from '../../ui/index.ts';

/** Phase für die Darstellung: Pausen zeigen den Inhalt der unterbrochenen Phase. */
export function effectivePhase(view: PlayerView): Phase {
  return view.phase === 'paused' ? (view.pausedFrom ?? 'paused') : view.phase;
}

export const sideOf = (view: PlayerView, id: string | null | undefined): PublicSide | undefined =>
  id ? view.sides.find((x) => x.id === id) : undefined;

/** Wählt die Wir-/Du-Form: Teamtexte sprechen das Team an („ihr“), Einzeltexte den Spieler („du“). */
export const form = (view: PlayerView): 'team' | 'solo' =>
  view.config.teamMode === 'solo' ? 'solo' : 'team';

interface BandProps {
  view: PlayerView;
  roomName: string;
  status: ConnStatus;
  serverOffsetMs: number;
  onLeave: () => void;
}

/**
 * Statusband auf der Tafel: Phase und Runde, die große Zahl der Phase (gesucht, Höchstgebot, Beweis, Platz), Zeit,
 * wer dran ist und der eigene Stand. Bleibt oben haften (nicht bei niedrigen Fenstern, z. B. Telefon quer); der obere
 * Rand reicht unter die Notch.
 */
export function StatusBand({ view, roomName, status, serverOffsetMs, onLeave }: BandProps) {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  const f = form(view);
  const mine = sideOf(view, view.me.sideId);
  const live = status === 'live';
  const figure = useBandFigure(view);
  const showTimer = ['round_intro', 'thinking', 'bidding', 'proving'].includes(phase);

  return (
    <header
      role="region"
      aria-label={t('player.band.label')}
      className="lx-board sticky top-0 z-20 bg-board pt-[env(safe-area-inset-top)] text-board-ink [@media(max-height:520px)]:static"
    >
      <div className="mx-auto max-w-2xl px-4 md:max-w-5xl">
        <div className="flex h-12 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm">
            <span className="font-semibold">
              {view.phase === 'paused' ? (
                <span className="inline-flex items-center gap-1">
                  <Pause aria-hidden strokeWidth={2} className="size-3.5" />
                  {t('player.phase.paused')}
                </span>
              ) : (
                t(`player.phase.${view.phase}`)
              )}
            </span>
            <span className="text-board-muted">
              {' · '}
              {view.roundNumber !== null
                ? t('player.band.round', { n: view.roundNumber, total: view.totalRounds })
                : roomName}
              {view.tiebreak ? ` · ${t('player.band.tiebreak')}` : ''}
            </span>
          </p>
          <span
            role="img"
            aria-label={live ? t('player.connected') : t(`realtime.${status}`)}
            title={live ? t('player.connected') : t(`realtime.${status}`)}
            className="grid size-8 shrink-0 place-items-center"
          >
            {live ? (
              <Wifi aria-hidden strokeWidth={1.75} className="size-4" />
            ) : (
              <WifiOff aria-hidden strokeWidth={2} className="size-4" />
            )}
          </span>
          <IconButton
            label={t('player.leave.button')}
            icon={<LogOut strokeWidth={1.75} />}
            onClick={onLeave}
            className="-mr-2 size-11 text-board-ink hover:bg-surface-2"
          />
        </div>

        {figure || showTimer ? (
          <div className="flex items-end justify-between gap-4 pb-3">
            {figure ? (
              <div className="grid min-w-0 gap-1">
                <p className="text-xs font-semibold tracking-wide text-board-muted uppercase">
                  {figure.label}
                </p>
                <p className="flex min-w-0 items-center gap-2.5">
                  <span className="lx-figure text-[2.75rem]">{figure.value}</span>
                  {figure.side ? (
                    <TeamChip
                      color={figure.side.color}
                      name={figure.side.name}
                      size="sm"
                      className="min-w-0 ring-1 ring-board-ink/25"
                    />
                  ) : null}
                  {figure.suffix ? <span className="text-sm text-board-muted">{figure.suffix}</span> : null}
                </p>
              </div>
            ) : (
              <span />
            )}
            {showTimer ? <BandClock view={view} serverOffsetMs={serverOffsetMs} /> : null}
          </div>
        ) : null}

        <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line py-1.5 text-sm">
          <TurnLine view={view} />
          {mine ? (
            <p className="flex shrink-0 items-baseline gap-1.5">
              <span className="text-board-muted">{t(`player.band.score.${f}`)}</span>
              <span className="lx-num font-display text-lg font-bold">{mine.score}</span>
            </p>
          ) : null}
        </div>
      </div>
    </header>
  );
}

interface Figure {
  label: string;
  value: ReactNode;
  side?: PublicSide;
  suffix?: string;
}

function useBandFigure(view: PlayerView): Figure | null {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  switch (phase) {
    case 'round_intro':
    case 'thinking': {
      const n = view.question?.answerCount ?? null;
      return {
        label: t('player.band.wanted'),
        value: n === null ? t('player.band.wantedUnknown') : t('player.question.wanted', { count: n }),
      };
    }
    case 'bidding': {
      const b = view.bidding;
      return {
        label: t('player.band.highBid'),
        value: b?.highBid ?? t('player.band.noBid'),
        side: sideOf(view, b?.highSideId),
      };
    }
    case 'proving': {
      const p = view.proving;
      if (!p) return null;
      return {
        label: t('player.band.proof'),
        value: `${String(p.correct)}/${String(p.target)}`,
        side: sideOf(view, p.sideId),
      };
    }
    case 'round_resolution': {
      const o = view.outcome;
      if (!o) return null;
      return {
        label: t('player.band.result'),
        value: `${String(o.correct)}/${String(o.bid)}`,
        side: sideOf(view, o.sideId),
      };
    }
    // Spielende: die Ergebnis-Tafel darunter zeigt den Platz groß.
    case 'standings': {
      const row = view.results?.rows.find((r) => r.sideId === view.me.sideId);
      if (!row || !view.results) return null;
      return {
        label: t('player.band.place'),
        value: `${String(row.rank)}.`,
        suffix: t('player.band.placeOf', { total: view.results.rows.length }),
      };
    }
    default:
      return null;
  }
}

/** Wer ist dran bzw. was gerade passiert – mit Form (Symbol, Gewicht), nicht nur Farbe. */
function TurnLine({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const phase = effectivePhase(view);
  const f = form(view);
  let text: ReactNode;
  let strong = false;
  if (view.phase === 'paused') text = t('player.band.turn.paused');
  else if (phase === 'lobby') text = t('player.band.turn.lobby');
  else if (phase === 'round_prep') text = t('player.band.turn.prep');
  else if (phase === 'round_intro' || phase === 'thinking') {
    const done = view.sides.filter((x) => x.thinkingDone).length;
    text = t('player.band.turn.done', { done, total: view.sides.length });
  } else if (phase === 'bidding') {
    const turn = sideOf(view, view.bidding?.turnSideId);
    if (view.me.canBid) {
      text = t(`player.band.turn.mine.${f}`);
      strong = true;
    } else if (turn)
      text = (
        // Bezeichnung zuerst und ungekürzt; nur der (lange) Seitenname wird abgeschnitten.
        <>
          <span className="shrink-0">{t('player.band.turn.other')}</span>{' '}
          <span className="min-w-0 truncate">{turn.name}</span>
        </>
      );
    else text = t('player.band.turn.opener');
  } else if (phase === 'proving') {
    const side = sideOf(view, view.proving?.sideId);
    if (side && side.id === view.me.sideId) {
      text = t(`player.band.turn.proving.mine.${f}`);
      strong = true;
    } else text = t(`player.band.turn.proving.other.${f}`, { name: side?.name ?? '' });
  } else if (phase === 'round_resolution' && view.outcome) {
    const side = sideOf(view, view.outcome.sideId);
    text = t(`player.band.turn.${view.outcome.result}`, { name: side?.name ?? '' });
  } else if (phase === 'finished') text = t('player.band.turn.finished');
  else text = t('player.band.turn.standings');

  return (
    <p className={cx('flex min-w-0 items-center gap-1.5', strong ? 'font-bold' : 'font-medium')}>
      {strong ? <Gavel aria-hidden strokeWidth={2} className="size-4 shrink-0" /> : null}
      {typeof text === 'string' ? <span className="truncate">{text}</span> : text}
    </p>
  );
}

/**
 * Restzeit auf der Tafel. Eigene Darstellung statt `ui/Timer`: dessen Dringlichkeitsfarbe (Karmin) läge auf Orange
 * unter 3:1. Hier kippt die Uhr in den letzten 10 Sekunden in ein Tinte-Schild (Form + Kontrast).
 */
function BandClock({ view, serverOffsetMs }: { view: PlayerView; serverOffsetMs: number }) {
  const { t } = useTranslation();
  const timer: TimerLike | null = view.timer;
  const running = timer?.running ?? false;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, [running]);

  if (!timer || timer.durationMs === null) {
    return <p className="shrink-0 pb-1 text-sm font-medium text-board-muted">{t('player.band.noLimit')}</p>;
  }
  const ms = remainingOf(timer, serverOffsetMs, now);
  const secs = ms === null ? null : Math.ceil(ms / 1000);
  const urgent = running && secs !== null && secs <= 10;
  const cue = running && (secs === 10 || secs === 5) ? t('player.band.timer.announce', { n: secs }) : '';
  const label = t(`player.band.timer.${timer.kind}`);
  return (
    <div className="grid shrink-0 justify-items-end gap-1">
      <p className="text-xs font-semibold tracking-wide text-board-muted uppercase">{label}</p>
      <span
        role="timer"
        aria-label={label}
        aria-live="off"
        className={cx(
          'lx-figure rounded-sm px-1.5 text-[2.25rem] transition-colors duration-(--lx-dur-fast)',
          urgent && 'bg-board-ink text-board',
          !running && 'opacity-70',
        )}
      >
        {ms === null ? '∞' : formatClock(ms)}
      </span>
      <span className="sr-only" aria-live="assertive">
        {cue}
      </span>
    </div>
  );
}
