import type { PublicProving, PublicVerdict, PublicView } from '@bidrix/game-engine';
import { Check, Repeat2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '../../ui/index.ts';
import { SideTag } from './StageBidding.tsx';
import { Panel } from './StageBoard.tsx';
import { RollingNumber } from './RollingNumber.tsx';
import { useSize } from './stageEnv.ts';

const R = 44;
const C = 2 * Math.PI * R;

/** Fortschrittsring „richtig / Gebot“ in Gebotsorange; der Strich wächst mit jeder richtigen Antwort. */
export function ProofRing({
  correct,
  target,
  compact,
}: {
  correct: number;
  target: number;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const size = useSize();
  const share = target > 0 ? Math.min(1, correct / target) : 0;
  return (
    <div
      role="img"
      aria-label={t('stage.proof.ring', { correct, target })}
      className={cx(
        'relative shrink-0',
        size(compact ? 'size-[150px]' : 'size-[290px]', 'size-40 md:size-52'),
      )}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--lx-surface-2)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke="var(--lx-accent)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - share)}
          className="lx-ring-progress"
          opacity={share === 0 ? 0 : 1}
        />
      </svg>
      <span aria-hidden className="absolute inset-0 grid place-content-center justify-items-center">
        <RollingNumber
          value={correct}
          className={cx('lx-figure', size(compact ? 'text-[64px]' : 'text-[132px]', 'text-6xl md:text-7xl'))}
        />
        <span
          className={cx(
            'lx-num font-semibold text-muted',
            size(compact ? 'text-[24px]' : 'text-[34px]', 'text-sm md:text-base'),
          )}
        >
          {t('stage.proof.of', { target })}
        </span>
      </span>
    </div>
  );
}

/**
 * Kreuz-Slots: offen gestrichelt, belegt als Karmin-Stempel mit dickem X (Form + Farbe – Karmin und Orange liegen
 * im Dunkeln nah beieinander, das X trägt die Unterscheidung).
 */
export function StrikeSlots({ strikes, max, compact }: { strikes: number; max: number; compact?: boolean }) {
  const { t } = useTranslation();
  const size = useSize();
  const many = max > 5;
  return (
    <div className={cx('grid', size('gap-3', 'gap-1.5'))}>
      <p
        aria-hidden
        className={cx('font-semibold text-muted', size(compact ? 'text-[24px]' : 'text-[28px]', 'text-sm'))}
      >
        {t('stage.proof.strikesLabel')}
      </p>
      <ul
        aria-label={t('stage.proof.strikes', { count: strikes, max })}
        className={cx('flex flex-wrap', size(compact ? 'gap-3' : 'gap-4', 'gap-2'))}
      >
        {Array.from({ length: max }, (_, i) => {
          const hit = i < strikes;
          return (
            <li
              key={i}
              data-state={hit ? 'strike' : 'open'}
              className={cx(
                'relative grid place-items-center rounded-md border-[3px]',
                compact
                  ? size(many ? 'size-[44px]' : 'size-[60px]', 'size-9')
                  : many
                    ? size('size-[68px]', 'size-9')
                    : size('size-[96px]', 'size-12 md:size-14'),
                hit ? 'border-danger' : 'lx-state-pending',
              )}
            >
              {hit ? (
                <span
                  aria-hidden
                  className="lx-strike-stamp absolute -inset-[3px] grid place-items-center rounded-md bg-danger text-danger-fg"
                >
                  <X strokeWidth={3.25} className="size-[72%]" />
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const VERDICT_ICON = {
  correct: <Check aria-hidden strokeWidth={3} />,
  wrong: <X aria-hidden strokeWidth={3} />,
  duplicate: <Repeat2 aria-hidden strokeWidth={2.25} />,
} as const;
const VERDICT_TONE = {
  correct: 'text-success',
  wrong: 'text-danger',
  duplicate: 'text-warning',
} as const;

/** Letztes Urteil – Texte nur, wie die Projektion sie liefert (falsche nur mit `showWrongAnswersPublicly`). */
export function VerdictLine({
  verdict,
  keyOf,
  compact,
}: {
  verdict: PublicVerdict | null;
  keyOf: string;
  /** In der Kopfzeile der dichten Antworttafel: flacher. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const size = useSize();
  const said = verdict
    ? verdict.verdict === 'wrong'
      ? verdict.text
      : (verdict.answerText ?? verdict.text)
    : null;
  return (
    <div
      aria-live="polite"
      data-testid="last-verdict"
      className={cx('min-w-0', size(compact ? 'min-h-14' : 'min-h-[76px]', 'min-h-11'))}
    >
      {verdict ? (
        <p
          key={keyOf}
          className={cx(
            'lx-swap-in flex items-center rounded-md bg-surface-2 [&>svg]:size-[1.1em] [&>svg]:shrink-0',
            size(
              compact ? 'h-14 gap-3 px-5 text-[26px]' : 'h-[76px] gap-4 px-6 text-[30px]',
              'min-h-11 gap-2 px-3 text-base',
            ),
          )}
        >
          <span
            className={cx(
              'flex items-center gap-[0.4em] font-bold [&>svg]:size-[1.1em]',
              VERDICT_TONE[verdict.verdict],
            )}
          >
            {VERDICT_ICON[verdict.verdict]}
            {t(`stage.proof.verdict.${verdict.verdict}`)}
          </span>
          {said ? <span className="min-w-0 truncate font-semibold">„{said}“</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export const verdictKey = (view: PublicView, p: PublicProving) =>
  `${String(p.correct)}:${String(p.strikes)}:${p.lastVerdict?.verdict ?? ''}:${String(view.revealed.length)}`;

/**
 * Beweis als Streifen für dichte Tafeln: wer beweist und „Noch N“, kleiner Ring, Kreuze. Das letzte Urteil steht in
 * der Kopfzeile der Antworttafel.
 */
export function ProofStrip({ view, proving: p }: { view: PublicView; proving: PublicProving }) {
  const { t } = useTranslation();
  return (
    <Panel as="section" data-layout="strip" className="flex shrink-0 items-center gap-8 px-8 py-4">
      <div className="grid max-w-[360px] min-w-[200px] justify-items-start gap-3">
        <SideTag view={view} sideId={p.sideId} className="h-12 px-4 text-[26px]" />
        <p className="lx-num font-display text-[30px] font-bold text-accent-ink">
          {p.remaining > 0 ? t('stage.proof.remaining', { count: p.remaining }) : t('stage.proof.reached')}
        </p>
      </div>
      <ProofRing correct={p.correct} target={p.target} compact />
      <StrikeSlots strikes={p.strikes} max={p.maxStrikes} compact />
    </Panel>
  );
}

/** Beweis-Paneel: wer beweist, Ring, „Noch N“, Kreuze und das letzte Urteil. */
export function ProofPanel({ view, proving }: { view: PublicView; proving: PublicProving }) {
  const { t } = useTranslation();
  const size = useSize();
  const p = proving;
  return (
    <Panel
      as="section"
      className={cx('grid content-between', size('w-[580px] shrink-0 gap-5 p-8', 'gap-4 p-4'))}
    >
      <div className={cx('flex items-center justify-between', size('gap-4', 'gap-2'))}>
        <SideTag
          view={view}
          sideId={p.sideId}
          className={cx('min-w-0', size('h-14 px-5 text-[30px]', 'h-8 px-3 text-sm'))}
        />
        <p
          className={cx(
            'lx-num shrink-0 font-display font-bold whitespace-nowrap text-accent-ink',
            size('text-[34px]', 'text-base'),
          )}
        >
          {p.remaining > 0 ? t('stage.proof.remaining', { count: p.remaining }) : t('stage.proof.reached')}
        </p>
      </div>
      <div className={cx('flex', 'justify-center')}>
        <ProofRing correct={p.correct} target={p.target} />
      </div>
      <StrikeSlots strikes={p.strikes} max={p.maxStrikes} />
      <VerdictLine verdict={p.lastVerdict} keyOf={verdictKey(view, p)} />
    </Panel>
  );
}
