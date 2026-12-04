import type { PlayerView, PublicVerdict } from '@bidrix/game-engine';
import { Check, Hourglass, Repeat2, Send, X } from 'lucide-react';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, cx, Input, TeamChip } from '../../ui/index.ts';
import { form, sideOf } from './PlayerStatus.tsx';

interface ProofPanelProps {
  view: PlayerView;
  busy: boolean;
  /** Frei getippter Begriff; `true` = angenommen (Feld wird geleert). */
  onSubmit: (text: string) => Promise<boolean>;
}

/**
 * Beweisphase: Fortschritt „richtig / Gebot“ als Ring, Kreuz-Slots, letztes Urteil. Die beweisende Seite reicht
 * zusätzlich Begriffe ein (frei getippt oder aus der Liste) und sieht ihre offenen Einreichungen; alle anderen sehen
 * den Fortschritt nur.
 */
export function ProofPanel({ view, busy, onSubmit }: ProofPanelProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const p = view.proving;
  if (!p) return null;
  const side = sideOf(view, p.sideId);
  const own = view.me.sideId === p.sideId;
  const f = form(view);
  const pending = view.me.sideId ? (view.pendingProofsBySide[view.me.sideId] ?? []) : [];

  return (
    <section aria-labelledby={titleId} className="grid gap-4 rounded-lg border border-line bg-surface p-4">
      <h2 id={titleId} className="sr-only">
        {t('player.proof.title')}
      </h2>
      <div className="flex items-center justify-between gap-3">
        {side ? <TeamChip color={side.color} name={side.name} size="sm" className="min-w-0" /> : <span />}
        <p className="text-sm font-medium text-muted">
          {own
            ? t(`player.proof.mine.${f}`, { count: p.target })
            : t(`player.proof.other.${f}`, { name: side?.name ?? '' })}
        </p>
      </div>

      <div className="flex items-center gap-5">
        <ProgressRing correct={p.correct} target={p.target} />
        <div className="grid min-w-0 gap-3">
          <p className="font-display text-xl font-bold">
            {p.remaining > 0
              ? t('player.proof.remaining', { count: p.remaining })
              : t('player.proof.reached')}
          </p>
          <StrikeSlots strikes={p.strikes} max={p.maxStrikes} />
        </div>
      </div>

      {p.lastVerdict ? <VerdictLine verdict={p.lastVerdict} /> : null}

      {own && view.me.canSubmitProof ? <SubmitForm busy={busy} onSubmit={onSubmit} /> : null}

      {own && pending.length > 0 ? (
        <section aria-labelledby={`${titleId}-pending`} className="grid gap-2">
          <h3 id={`${titleId}-pending`} className="text-sm font-semibold text-muted">
            {t('player.proof.pending')}
          </h3>
          <ul aria-labelledby={`${titleId}-pending`} className="grid gap-1.5">
            {pending.map((a) => (
              <li
                key={a.id}
                className="lx-state-pending flex min-h-11 items-center gap-2.5 rounded-sm border px-3 py-2"
              >
                <Hourglass aria-hidden strokeWidth={1.5} className="size-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 break-words">{a.text}</span>
                <span className="shrink-0 text-xs text-faint">
                  {a.playerId === null
                    ? t('player.proof.byHost')
                    : (view.players.find((x) => x.id === a.playerId)?.name ?? '')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

const R = 34;
const C = 2 * Math.PI * R;

/** Fortschrittsring in `accent`; der Strich wächst mit jeder richtigen Antwort (reduzierte Bewegung: springt). */
function ProgressRing({ correct, target }: { correct: number; target: number }) {
  const { t } = useTranslation();
  const share = target > 0 ? Math.min(1, correct / target) : 0;
  return (
    <div
      role="img"
      aria-label={t('player.proof.ring', { correct, target })}
      className="relative size-28 shrink-0"
    >
      <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r={R} fill="none" stroke="var(--lx-surface-2)" strokeWidth="8" />
        <circle
          cx="40"
          cy="40"
          r={R}
          fill="none"
          stroke="var(--lx-accent)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - share)}
          className="lx-ring-progress"
          opacity={share === 0 ? 0 : 1}
        />
      </svg>
      <span aria-hidden className="absolute inset-0 flex items-center justify-center">
        <span className="lx-figure text-[2rem]">{correct}</span>
        <span className="lx-figure text-lg text-muted">/{target}</span>
      </span>
    </div>
  );
}

/** Kreuz-Slots: gefüllt Karmin mit X, offen gestrichelt (Form, nicht nur Farbe). */
function StrikeSlots({ strikes, max }: { strikes: number; max: number }) {
  const { t } = useTranslation();
  const small = max > 5;
  return (
    <ul aria-label={t('player.proof.strikes', { count: strikes, max })} className="flex flex-wrap gap-2">
      {Array.from({ length: max }, (_, i) => {
        const hit = i < strikes;
        return (
          <li
            key={i}
            className={cx(
              'grid place-items-center rounded-sm border-2 transition-[background-color,border-color] duration-(--lx-dur-base) ease-out',
              small ? 'size-8' : 'size-10',
              hit ? 'border-danger bg-danger text-danger-fg' : 'lx-state-pending',
            )}
          >
            {hit ? (
              <X aria-hidden strokeWidth={2.5} className={cx('lx-strike-x', small ? 'size-5' : 'size-6')} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function VerdictLine({ verdict }: { verdict: PublicVerdict }) {
  const { t } = useTranslation();
  const v = verdict.verdict;
  const shown = v === 'wrong' ? verdict.text : verdict.answerText;
  const text = shown ? t(`player.proof.verdict.${v}`, { text: shown }) : t(`player.proof.verdict.${v}Plain`);
  return (
    <p
      role="status"
      className={cx(
        'flex items-center gap-2 rounded-sm px-3 py-2 text-sm font-semibold',
        v === 'correct' && 'bg-success-soft text-success',
        v === 'wrong' && 'bg-danger-soft text-danger',
        v === 'duplicate' && 'lx-state-conflict bg-warning-soft text-warning',
      )}
    >
      {v === 'correct' ? <Check aria-hidden strokeWidth={2.25} className="size-4 shrink-0" /> : null}
      {v === 'wrong' ? <X aria-hidden strokeWidth={2.25} className="size-4 shrink-0" /> : null}
      {v === 'duplicate' ? <Repeat2 aria-hidden strokeWidth={1.75} className="size-4 shrink-0" /> : null}
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

function SubmitForm({ busy, onSubmit }: { busy: boolean; onSubmit: (text: string) => Promise<boolean> }) {
  const { t } = useTranslation();
  const hintId = useId();
  const [text, setText] = useState('');
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (!v || busy) return;
    void onSubmit(v).then((ok) => {
      if (ok) setText((cur) => (cur.trim() === v ? '' : cur));
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-1.5">
      <div className="flex gap-2">
        <Input
          aria-label={t('player.proof.input')}
          aria-describedby={hintId}
          placeholder={t('player.proof.placeholder')}
          value={text}
          maxLength={200}
          enterKeyHint="send"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onFocus={(e) => {
            // Die Bildschirmtastatur verkleinert das Fenster; das Feld nicht unter dem klebenden Spielstand verlieren.
            const el = e.currentTarget;
            window.setTimeout(() => {
              if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
            }, 300);
          }}
          className="h-12 scroll-mt-36 text-base"
        />
        {/* Bleibt aktiv (kein ausgegrauter Hauptknopf); ein leeres Feld wird beim Absenden ignoriert. */}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          busy={busy}
          icon={<Send strokeWidth={1.75} />}
          className="shrink-0"
        >
          {t('player.proof.send')}
        </Button>
      </div>
      <p id={hintId} className="text-xs text-faint">
        {t('player.proof.fromList')}
      </p>
    </form>
  );
}
