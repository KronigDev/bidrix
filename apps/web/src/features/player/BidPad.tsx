import type { Bid, PlayerView } from '@bidrix/game-engine';
import { MAX_BID } from '@bidrix/shared';
import { Gavel, Minus, Plus } from 'lucide-react';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, cx, TeamChip } from '../../ui/index.ts';
import { form, sideOf } from './PlayerStatus.tsx';

interface BidPadProps {
  view: PlayerView;
  /** Ein Gebot oder Pass ist unterwegs (Sperre gegen Doppeltippen). */
  busy: boolean;
  onBid: (amount: number) => void;
  onPass: () => void;
}

type Check = { ok: true; amount: number } | { ok: false; reason: string };

/**
 * Bieten am Telefon: große Zahl, „−“ und „+N“ (Mindestschritt), Bieten mit einem Tippen, Passen. Startet beim
 * nächsten gültigen Gebot und springt mit, wenn jemand höher bietet. Nicht am Zug: alles gesperrt, Grund sichtbar.
 */
export function BidPad({ view, busy, onBid, onPass }: BidPadProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const passReasonId = useId();
  const { me } = view;
  const min = me.minBid ?? view.config.minBid;
  const max = me.maxBid;
  // `maxBid: 'unlimited'` meldet die Schema-Grenze; die ist keine Obergrenze, die man anzeigen sollte.
  const shownMax = max !== null && max < MAX_BID ? max : null;
  const step = view.config.bidIncrement;

  // Eingabe folgt dem Mindestgebot: neues Höchstgebot → Feld startet beim neuen Minimum.
  const [draft, setDraft] = useState({ min, text: String(min) });
  if (draft.min !== min) setDraft({ min, text: String(min) });
  const text = draft.min === min ? draft.text : String(min);
  const setText = (v: string) => {
    setDraft({ min, text: v });
  };

  const value = /^\d+$/u.test(text) ? Number(text) : null;
  const check: Check =
    value === null
      ? { ok: false, reason: t('player.bid.invalid.empty') }
      : value < min
        ? { ok: false, reason: t('player.bid.invalid.low', { min }) }
        : max !== null && value > max
          ? { ok: false, reason: t('player.bid.invalid.high', { max }) }
          : { ok: true, amount: value };

  const reason = waitReason(view, t);
  const can = me.canBid;
  const passReason = can && !me.canPass ? t('player.bid.reason.passOpening') : null;
  const base = value ?? min;

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (can && check.ok && !busy) onBid(check.amount);
  };

  return (
    <section
      aria-labelledby={`${reasonId}-title`}
      className={cx(
        'grid gap-4 rounded-lg border-2 p-4 transition-colors duration-(--lx-dur-fast)',
        can ? 'border-accent-ink bg-surface' : 'lx-state-pending bg-surface',
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={`${reasonId}-title`} className="font-display text-lg font-bold">
          {t('player.bid.title')}
        </h2>
        <p className="lx-num text-xs text-muted">
          {shownMax === null
            ? t('player.bid.rangeOpen', { min })
            : t('player.bid.range', { min, max: shownMax })}
        </p>
      </div>

      <form onSubmit={submit} className="grid gap-4">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <button
            type="button"
            aria-label={t('player.bid.down', { step })}
            disabled={!can || value === null || value <= min}
            onClick={() => {
              if (value !== null) setText(String(Math.max(min, value - step)));
            }}
            className="lx-press grid size-14 place-items-center rounded-md border border-state text-ink transition-[background-color,transform] duration-(--lx-dur-fast) select-none hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40 [&>svg]:size-6"
          >
            <Minus aria-hidden strokeWidth={2.25} />
          </button>
          <input
            aria-label={t('player.bid.amount')}
            aria-describedby={check.ok ? undefined : `${reasonId}-invalid`}
            aria-invalid={!check.ok || undefined}
            inputMode="numeric"
            enterKeyHint="send"
            autoComplete="off"
            disabled={!can}
            value={text}
            onChange={(e) => {
              setText(e.target.value.replace(/\D+/gu, '').slice(0, 4));
            }}
            onFocus={(e) => {
              e.target.select();
            }}
            className="lx-figure h-20 w-full min-w-0 rounded-md bg-transparent text-center text-figure-lg text-ink outline-offset-2 disabled:text-muted"
          />
          <button
            type="button"
            aria-label={t('player.bid.up', { step })}
            disabled={!can || (max !== null && base + step > max)}
            onClick={() => {
              setText(String(value === null ? min : Math.max(min, value + step)));
            }}
            className="lx-press grid h-14 min-w-14 place-items-center rounded-md border border-state px-3 font-display text-xl font-extrabold text-ink transition-[background-color,transform] duration-(--lx-dur-fast) select-none hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span aria-hidden className="inline-flex items-center">
              <Plus strokeWidth={2.5} className="size-4" />
              {step}
            </span>
          </button>
        </div>
        {!check.ok && can ? (
          <p
            id={`${reasonId}-invalid`}
            role="alert"
            className="-mt-2 text-center text-sm font-medium text-danger"
          >
            {check.reason}
          </p>
        ) : null}

        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
          <Button
            size="xl"
            variant="secondary"
            disabled={!me.canPass}
            busy={busy && me.canPass}
            aria-describedby={passReason ? passReasonId : reason ? reasonId : undefined}
            onClick={() => {
              if (!busy) onPass();
            }}
          >
            {t('player.bid.pass')}
          </Button>
          <Button
            type="submit"
            size="xl"
            variant="primary"
            disabled={!can || !check.ok}
            busy={busy}
            aria-describedby={reason ? reasonId : undefined}
            icon={<Gavel strokeWidth={1.75} />}
          >
            {t('player.bid.submit', { amount: text || min })}
          </Button>
        </div>
      </form>

      {reason ? (
        <p id={reasonId} className="text-center text-sm font-medium text-muted">
          {reason}
        </p>
      ) : null}
      {passReason ? (
        <p id={passReasonId} className="text-center text-sm text-muted">
          {passReason}
        </p>
      ) : null}
    </section>
  );
}

function waitReason(view: PlayerView, t: ReturnType<typeof useTranslation>['t']): string | null {
  const { me } = view;
  if (me.canBid) return null;
  const f = form(view);
  const side = sideOf(view, me.sideId);
  if (!side) return t('player.bid.reason.noSide');
  if (side.passed) return t(`player.bid.reason.passed.${f}`);
  const turn = sideOf(view, view.bidding?.turnSideId);
  if (!turn) return t('player.bid.reason.opener');
  return t(`player.bid.reason.turn.${f}`, { name: turn.name });
}

/** Gebotsleiter: neueste oben; Pässe, Zeitablauf und Regie-Einträge mit Text, nicht nur Farbe. */
export function BidHistory({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const history = view.bidding?.history ?? [];
  if (history.length === 0) return null;
  const high = view.bidding?.highBid ?? null;
  const rows = [...history].reverse();
  return (
    <section aria-labelledby="bid-history-title" className="grid gap-2">
      <h2 id="bid-history-title" className="text-sm font-semibold text-muted">
        {t('player.bid.history')}
      </h2>
      <ul aria-labelledby="bid-history-title" className="grid gap-1.5">
        {rows.map((b, i) => (
          <HistoryRow
            key={`${String(b.at)}-${String(i)}`}
            view={view}
            bid={b}
            top={b.amount !== null && b.amount === high}
          />
        ))}
      </ul>
    </section>
  );
}

function HistoryRow({ view, bid, top }: { view: PlayerView; bid: Bid; top: boolean }) {
  const { t } = useTranslation();
  const side = sideOf(view, bid.sideId);
  const who =
    bid.timeout === true
      ? t('player.bid.timeout')
      : bid.source === 'host'
        ? t('player.bid.byHost')
        : (view.players.find((p) => p.id === bid.playerId)?.name ?? '');
  return (
    <li
      className={cx(
        'flex min-h-11 items-center gap-3 rounded-sm border px-3 py-1.5',
        top ? 'border-accent-ink bg-surface' : 'border-line bg-surface',
        bid.amount === null && 'lx-state-pending',
      )}
    >
      {side ? <TeamChip color={side.color} name={side.name} size="sm" className="min-w-0" /> : null}
      <span className="min-w-0 flex-1 truncate text-xs text-muted">{who}</span>
      {bid.amount === null ? (
        <span className="text-sm font-semibold text-muted">{t('player.bid.passed')}</span>
      ) : (
        <span className="lx-figure text-2xl">{bid.amount}</span>
      )}
    </li>
  );
}
