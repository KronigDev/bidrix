import type { HostView } from '@bidrix/game-engine';
import { Check, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Command } from '../../lib/socket.ts';
import { Avatar, Badge, cx } from '../../ui/index.ts';
import { shownPhase } from './actions.ts';
import { ScoreAdjustDialog } from './ScoreAdjustDialog.tsx';

interface Props {
  view: HostView;
  connected: string[];
  run: (c: Command, key?: string) => Promise<boolean>;
}

function Marker({ tone, children }: { tone: 'turn' | 'bidder' | 'muted' | 'done'; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex h-5 items-center gap-1 rounded-full px-2 text-[0.6875rem] font-semibold whitespace-nowrap',
        tone === 'turn' && 'bg-accent text-accent-fg',
        tone === 'bidder' && 'border border-accent-ink text-accent-ink',
        tone === 'muted' && 'lx-state-pending border text-muted',
        tone === 'done' && 'bg-success-soft text-success',
      )}
    >
      {children}
    </span>
  );
}

/**
 * Seitenspalte: je Seite Farbe, Name, Stand, Mitglieder (Verbindung, Gäste) und Zustandsmarken der Runde
 * (am Zug, Höchstgebot/beweist, gepasst, fertig). Punktekorrektur je Seite.
 */
export function ControlSides({ view, connected, run }: Props) {
  const { t } = useTranslation();
  const phase = shownPhase(view);
  const r = view.round;
  const b = r?.bidding ?? null;
  const p = r?.proving ?? null;
  const sides = [...view.sides].sort((x, y) => x.position - y.position);
  const solo = view.config.teamMode === 'solo';
  return (
    <section aria-labelledby="ctl-sides-h" className="grid content-start gap-2">
      <h2 id="ctl-sides-h" className="text-sm font-semibold">
        {t(solo ? 'control.sides.players' : 'control.sides.title')}
      </h2>
      <ul className="grid gap-2">
        {sides.map((x) => {
          const members = view.players.filter((pl) => pl.sideId === x.id && !pl.removed);
          const inRound = !r || r.sideIds.includes(x.id);
          const isTurn = phase === 'bidding' && b?.turnSideId === x.id;
          const isHigh = phase === 'bidding' && b?.highSideId === x.id;
          const proving = (phase === 'proving' || phase === 'round_resolution') && p?.sideId === x.id;
          const passed = phase === 'bidding' && (b?.passed.includes(x.id) ?? false);
          const award = r?.outcome?.awards[x.id];
          return (
            <li
              key={x.id}
              aria-label={x.name}
              aria-current={isTurn ? 'true' : undefined}
              data-team={x.color}
              className={cx(
                'lx-plate grid gap-1.5 px-3 py-2',
                (isTurn || proving) && 'border-2 border-accent',
                // Gepasst/nicht dabei: Form statt Blässe (gestrichelte Kante), damit Text lesbar bleibt.
                (passed || !inRound) && !(isTurn || proving) && 'lx-state-pending',
              )}
            >
              <div className="flex items-center gap-2">
                <span aria-hidden className="size-3 shrink-0 rounded-full bg-team ring-1 ring-team-ink" />
                <span className="min-w-0 flex-1 truncate font-semibold" title={x.name}>
                  {x.name}
                </span>
                <span className="lx-num font-display text-2xl leading-none font-bold">
                  <span className="sr-only">{t('control.points', { count: x.score })}</span>
                  <span aria-hidden>{x.score}</span>
                </span>
                <ScoreAdjustDialog
                  sides={sides}
                  sideId={x.id}
                  onSubmit={(sideId, delta, reason) =>
                    run({ type: 'score.adjust', sideId, delta, reason }, `adjust:${sideId}`)
                  }
                />
              </div>
              <div className="flex flex-wrap gap-1 empty:hidden">
                {isTurn ? <Marker tone="turn">{t('control.sides.turn')}</Marker> : null}
                {isHigh ? <Marker tone="bidder">{t('control.sides.high')}</Marker> : null}
                {proving ? <Marker tone="bidder">{t('control.sides.proving')}</Marker> : null}
                {passed ? <Marker tone="muted">{t('control.sides.passed')}</Marker> : null}
                {!inRound ? <Marker tone="muted">{t('control.sides.notInRound')}</Marker> : null}
                {phase === 'thinking' ? (
                  x.thinkingDone ? (
                    <Marker tone="done">
                      <Check aria-hidden className="size-3" strokeWidth={2.5} />
                      {t('control.sides.done')}
                    </Marker>
                  ) : (
                    <Marker tone="muted">{t('control.sides.thinking')}</Marker>
                  )
                ) : null}
                {award !== undefined && award !== 0 ? (
                  <span className="lx-num text-xs font-semibold text-muted">
                    {t('control.sides.award', {
                      delta: award > 0 ? `+${String(award)}` : `−${String(-award)}`,
                    })}
                  </span>
                ) : null}
              </div>
              {solo && members.length === 1 && members[0]?.name === x.name ? null : (
                <ul aria-label={t('control.sides.members', { side: x.name })} className="grid gap-0.5">
                  {members.length === 0 ? (
                    <li className="text-xs text-muted">{t('control.sides.oral')}</li>
                  ) : (
                    members.map((m) => {
                      const online = connected.includes(m.id);
                      return (
                        <li key={m.id} className="flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
                          <Avatar seed={m.avatarSeed} name={m.name} size={20} />
                          <span className="min-w-0 truncate" title={m.name}>
                            {m.name}
                          </span>
                          {m.hostManaged ? (
                            <Badge className="h-5 px-1.5 text-[0.6875rem]">{t('lobby.guest')}</Badge>
                          ) : online ? null : (
                            <WifiOff
                              role="img"
                              aria-label={t('lobby.offline')}
                              className="size-3.5 shrink-0 text-warning"
                              strokeWidth={1.5}
                            />
                          )}
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
