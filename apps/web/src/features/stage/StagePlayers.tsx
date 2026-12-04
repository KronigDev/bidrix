import type { PublicPlayer } from '@bidrix/game-engine';
import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, cx } from '../../ui/index.ts';
import { RollingNumber } from './RollingNumber.tsx';
import { EASE_OUT, useShows, useStageEnv } from './stageEnv.ts';

/** Zeilenhöhe auf der Leinwand nach Spielerzahl – die Schiene bleibt ohne Scrollen lesbar. */
function rowSize(n: number): { row: string; avatar: number; name: string; score: string } {
  if (n <= 6) return { row: 'h-[80px]', avatar: 52, name: 'text-[30px]', score: 'text-[36px]' };
  if (n <= 8) return { row: 'h-[66px]', avatar: 44, name: 'text-[26px]', score: 'text-[30px]' };
  if (n <= 10) return { row: 'h-[54px]', avatar: 36, name: 'text-[22px]', score: 'text-[26px]' };
  return { row: 'h-[44px]', avatar: 30, name: 'text-[19px]', score: 'text-[22px]' };
}

/**
 * Spielerschiene: ein Schild je Spieler in Zugreihenfolge. Das weiße Schild des aktiven Spielers gleitet zum
 * nächsten (Position aus offsetTop – unabhängig von der Skalierung der Leinwand).
 */
export function StagePlayers({ players, showDone }: { players: PublicPlayer[]; showDone: boolean }) {
  const { t } = useTranslation();
  const { variant, reduced } = useStageEnv();
  const shows = useShows();
  const display = variant === 'display';
  const size = rowSize(players.length);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const active = players.find((p) => p.isActive) ?? null;
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const el = active ? rows.current.get(active.id) : undefined;
    setBox(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [active, players.length, variant]);

  return (
    <ul
      aria-label={t('stage.players')}
      className={cx('relative grid content-start', display ? 'gap-2' : 'gap-1.5')}
    >
      <motion.li
        aria-hidden
        className="lx-plate pointer-events-none absolute inset-x-0 top-0 border-white"
        initial={false}
        animate={{ y: box?.top ?? 0, height: box?.height ?? 0, opacity: box ? 1 : 0 }}
        transition={
          reduced
            ? { duration: 0 }
            : { y: { duration: 0.3, ease: EASE_OUT }, height: { duration: 0.3 }, opacity: { duration: 0.15 } }
        }
      />
      {players.map((p) => {
        const isActive = p.id === active?.id;
        const state = isActive
          ? 'active'
          : p.sittingOut
            ? 'sittingOut'
            : showDone && p.thinkingDone
              ? 'done'
              : null;
        return (
          <li
            key={p.id}
            ref={(el) => {
              if (el) rows.current.set(p.id, el);
              else rows.current.delete(p.id);
            }}
            aria-current={isActive ? 'true' : undefined}
            className={cx(
              'relative flex items-center rounded-sm transition-colors duration-300',
              display ? cx(size.row, 'gap-4 px-4') : 'h-12 gap-3 px-3',
              isActive ? 'text-ink' : 'bg-black/15 text-board-ink',
            )}
          >
            <Avatar
              seed={p.avatarSeed}
              name={p.name}
              size={display ? size.avatar : 32}
              className={cx('ring-1 ring-white/40', p.sittingOut && 'opacity-50')}
            />
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className={cx('truncate font-semibold', display ? size.name : 'text-base')}>
                {p.name}
              </span>
              {state ? (
                <span
                  className={cx(
                    'flex items-center gap-1 font-medium',
                    display ? 'text-[18px]' : 'text-xs',
                    isActive ? 'text-accent-ink' : 'text-board-muted',
                  )}
                >
                  {state === 'done' ? <Check aria-hidden strokeWidth={2.5} className="size-[1em]" /> : null}
                  {t(`stage.${state}`)}
                </span>
              ) : null}
            </span>
            {shows('scores') ? (
              <RollingNumber
                testId={`score-${p.id}`}
                value={p.score}
                className={cx('font-display font-semibold', display ? size.score : 'text-lg')}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
