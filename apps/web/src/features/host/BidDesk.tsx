import type { Bid, HostView } from '@bidrix/game-engine';
import { MAX_BID } from '@bidrix/shared';
import { Gavel, Hand, MonitorSmartphone, TimerOff } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Command, GameEvent } from '../../lib/socket.ts';
import { Button, cx, Dialog, Field, Input, Kbd, TeamChip } from '../../ui/index.ts';
import { currentQuestion, sideOf } from './actions.ts';

/** Griff, mit dem das Pult Ziffern aus dem globalen Kürzel ins Gebotsfeld schreibt. */
export interface BidEntryHandle {
  typeDigit: (digit: string) => void;
}

interface Props {
  view: HostView;
  events: GameEvent[];
  run: (c: Command, key?: string) => Promise<boolean>;
  isBusy: (key: string) => boolean;
  entryRef: RefObject<BidEntryHandle | null>;
}

/** Höchstes gültiges Gebot dieser Frage (Regie kennt die Lösungsliste). */
export function maxBidOf(v: HostView): number {
  const q = currentQuestion(v);
  return v.config.maxBid === 'answer_count' && q ? q.answers.length : MAX_BID;
}

export function minNextBid(v: HostView): number {
  const high = v.round?.bidding?.highBid ?? null;
  return high === null ? v.config.minBid : high + v.config.bidIncrement;
}

const eventData = (e: GameEvent) => (e.data ?? {}) as Record<string, unknown>;

type Rung = Bid & { kind: 'bid' | 'award' | 'pass' | 'timeout' };

/**
 * Gebotshistorie mit Art je Eintrag. Ein Pass durch Zeitablauf trägt `timeout: true`, ein Zuschlag `award: true`;
 * ältere Stände ohne die Felder erkennt das Pult noch an den Ereignissen `bid.passed` (mit `timeout`) und
 * `bid.awarded` (gleiche Seite und Zeitmarke).
 */
export function ladderOf(v: HostView, events: GameEvent[]): Rung[] {
  const history = v.round?.bidding?.history ?? [];
  const marked = (type: string, pred: (d: Record<string, unknown>) => boolean, h: Bid) =>
    events.some(
      (e) => e.type === type && e.at === h.at && eventData(e).sideId === h.sideId && pred(eventData(e)),
    );
  return history.map((h) => {
    if (h.amount === null)
      return {
        ...h,
        kind:
          h.timeout === true || (h.source === 'host' && marked('bid.passed', (d) => d.timeout === true, h))
            ? 'timeout'
            : 'pass',
      };
    return {
      ...h,
      kind:
        h.award === true || (h.source === 'host' && marked('bid.awarded', () => true, h)) ? 'award' : 'bid',
    };
  });
}

function BidEntry({
  view,
  run,
  isBusy,
  entryRef,
  refocusRef,
}: Omit<Props, 'events'> & { refocusRef: RefObject<boolean> }) {
  const { t } = useTranslation();
  const b = view.round?.bidding;
  const turn = sideOf(view, b?.turnSideId);
  const min = minNextBid(view);
  const max = maxBidOf(view);
  const [value, setValue] = useState(String(min));
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Fokus per Ziffernkürzel: nicht alles markieren, sonst ersetzte die nächste Ziffer die erste.
  const typed = useRef(false);

  useEffect(() => {
    entryRef.current = {
      typeDigit: (d) => {
        setValue(d);
        setError(null);
        typed.current = true;
        input.current?.focus();
        typed.current = false;
      },
    };
    return () => {
      entryRef.current = null;
    };
  }, [entryRef]);

  // Nach einem Gebot aus dem Feld heraus steht der Fokus wieder im neuen Feld (nächster Zug, Wert markiert).
  useEffect(() => {
    if (!refocusRef.current) return;
    refocusRef.current = false;
    input.current?.focus();
  }, [refocusRef]);

  if (!b || !turn) return null;
  const canPass = b.highBid !== null;
  const submit = () => {
    const n = Number(value);
    if (!Number.isInteger(n) || value.trim() === '' || n < min || n > max) {
      setError(t('control.bid.range', { min, max }));
      return;
    }
    setError(null);
    refocusRef.current = document.activeElement === input.current;
    void run({ type: 'bid.place', sideId: turn.id, amount: n }, 'bid').then((ok) => {
      if (!ok) refocusRef.current = false;
    });
  };
  return (
    <form
      noValidate
      className="grid content-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="ctl-bid" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <span>{t('control.bid.for', { side: turn.name })}</span>
      </label>
      <div className="flex flex-wrap items-stretch gap-2">
        <Input
          ref={input}
          id="ctl-bid"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby="ctl-bid-hint"
          onFocus={(e) => {
            if (!typed.current) e.currentTarget.select();
          }}
          onChange={(e) => {
            setValue(e.target.value.replace(/[^0-9]/gu, '').slice(0, 4));
            setError(null);
          }}
          className="lx-num h-12 w-24 text-center font-display text-2xl font-bold"
        />
        <Button type="submit" variant="primary" size="lg" busy={isBusy('bid')} aria-keyshortcuts="Enter">
          <Gavel aria-hidden className="size-4" strokeWidth={1.5} />
          {t('control.bid.place')}
          <span aria-hidden className="hidden lg:inline-flex">
            <Kbd>Enter</Kbd>
          </span>
        </Button>
        <Button
          size="lg"
          disabled={!canPass}
          busy={isBusy('pass')}
          aria-keyshortcuts="P"
          onClick={() => void run({ type: 'bid.pass', sideId: turn.id }, 'pass')}
        >
          <Hand aria-hidden className="size-4" strokeWidth={1.5} />
          {t('control.bid.pass')}
          <span aria-hidden className="hidden lg:inline-flex">
            <Kbd>P</Kbd>
          </span>
        </Button>
      </div>
      <p
        id="ctl-bid-hint"
        className={cx('text-xs', error ? 'font-semibold text-board-ink' : 'text-muted')}
        role={error ? 'alert' : undefined}
      >
        {error ?? (canPass ? t('control.bid.hint') : t('control.bid.hintOpen'))}
      </p>
    </form>
  );
}

function AwardDialog({ view, run }: Pick<Props, 'view' | 'run'>) {
  const { t } = useTranslation();
  const ids = view.round?.sideIds ?? [];
  const sides = ids.map((id) => sideOf(view, id)).filter((x) => x !== null);
  const max = maxBidOf(view);
  const b = view.round?.bidding;
  const [open, setOpen] = useState(false);
  const [sideId, setSideId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setSideId(b?.highSideId ?? b?.turnSideId ?? sides[0]?.id ?? '');
          setAmount(String(b?.highBid ?? minNextBid(view)));
          setError(null);
        }
      }}
      trigger={
        <Button size="sm" disabled={view.phase === 'paused'}>
          {t('control.award.open')}
        </Button>
      }
      title={t('control.award.title')}
      description={t('control.award.body')}
      closeLabel={t('common.close')}
    >
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(amount);
          if (!Number.isInteger(n) || amount.trim() === '' || n < 1 || n > max) {
            setError(t('control.award.range', { max }));
            return;
          }
          setBusy(true);
          void run({ type: 'bid.award', sideId, amount: n }, 'award').then((ok) => {
            setBusy(false);
            if (ok) setOpen(false);
          });
        }}
      >
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-[0.8125rem] font-medium">{t('control.award.side')}</legend>
          <div className="flex flex-wrap gap-2">
            {sides.map((x) => (
              <label
                key={x.id}
                data-team={x.color}
                className={cx(
                  'lx-press flex h-10 cursor-pointer items-center gap-2 rounded-sm border-2 px-3 text-sm font-semibold',
                  sideId === x.id ? 'border-team-ink bg-team text-team-on' : 'border-line',
                )}
              >
                <input
                  type="radio"
                  name="award-side"
                  value={x.id}
                  checked={sideId === x.id}
                  onChange={() => {
                    setSideId(x.id);
                  }}
                  className="accent-current"
                />
                {x.name}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={t('control.award.amount')} hint={t('control.award.amountHint', { max })} error={error}>
          <Input
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^0-9]/gu, '').slice(0, 4));
              setError(null);
            }}
            className="lx-num w-32"
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" busy={busy} disabled={!sideId}>
            {t('control.award.submit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Ladder({ view, events }: Pick<Props, 'view' | 'events'>) {
  const { t } = useTranslation();
  const b = view.round?.bidding;
  const rungs = ladderOf(view, events);
  const turn = sideOf(view, b?.turnSideId);
  const name = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? '';
  const source = (r: Rung) => {
    if (r.kind === 'timeout') return t('control.ladder.timeout');
    if (r.kind === 'award') return t('control.ladder.award');
    if (r.amount === null)
      return r.source === 'player'
        ? t('control.ladder.passBy', { name: name(r.playerId) })
        : t('control.ladder.hostPass');
    return r.source === 'player' ? name(r.playerId) : t('control.ladder.host');
  };
  return (
    <section aria-labelledby="ctl-ladder-h" className="grid content-start gap-2">
      <h3 id="ctl-ladder-h" className="text-sm font-semibold">
        {t('control.ladder.title')}
      </h3>
      <ol aria-label={t('control.ladder.title')} className="grid gap-1">
        {turn ? (
          <li className="lx-state-pending flex h-9 items-center gap-3 rounded-sm border px-3 text-sm text-muted">
            <span className="w-12 shrink-0 text-right font-display text-lg font-bold" aria-hidden>
              ?
            </span>
            <TeamChip color={turn.color} name={turn.name} size="sm" variant="outline" />
            <span>{t('control.ladder.turn')}</span>
          </li>
        ) : null}
        {[...rungs].reverse().map((r, i) => {
          const side = sideOf(view, r.sideId);
          const pass = r.amount === null;
          const top = !pass && r.amount === b?.highBid && r.sideId === b.highSideId;
          return (
            <li
              key={`${String(r.at)}-${r.sideId}-${String(rungs.length - i)}`}
              className={cx(
                'flex h-9 items-center gap-3 rounded-sm border px-3 text-sm',
                top ? 'border-2 border-accent bg-accent-soft' : 'border-line',
                // Gebote von Geräten gleiten herein; Regie-Eingaben (Tastatur) erscheinen sofort.
                r.source === 'player' &&
                  'transition-[opacity,translate] duration-(--lx-dur-base) ease-out starting:-translate-y-1 starting:opacity-0',
              )}
            >
              <span
                className={cx(
                  'lx-num w-12 shrink-0 text-right font-display font-bold',
                  pass ? 'text-sm text-muted' : 'text-lg',
                )}
              >
                {pass ? t('control.ladder.pass') : r.amount}
              </span>
              {side ? <TeamChip color={side.color} name={side.name} size="sm" /> : null}
              <span className={cx('flex min-w-0 items-center gap-1.5 truncate', pass ? 'text-muted' : '')}>
                {r.kind === 'timeout' ? (
                  <TimerOff aria-hidden className="size-3.5 shrink-0 text-warning" strokeWidth={1.5} />
                ) : r.source === 'player' ? (
                  <MonitorSmartphone aria-hidden className="size-3.5 shrink-0 text-faint" strokeWidth={1.5} />
                ) : null}
                <span className="truncate">{source(r)}</span>
              </span>
            </li>
          );
        })}
        {rungs.length === 0 && !turn ? (
          <li className="text-sm text-muted">{t('control.ladder.empty')}</li>
        ) : null}
      </ol>
    </section>
  );
}

/** Bietpult: Höchstgebot, Gebot für die Seite am Zug erfassen, Pass, Zuschlag, Bieten beenden, Gebotsleiter. */
export function BidDesk({ view, events, run, isBusy, entryRef }: Props) {
  const { t } = useTranslation();
  const refocusRef = useRef(false);
  const b = view.round?.bidding;
  if (!b) return null;
  const high = sideOf(view, b.highSideId);
  const max = maxBidOf(view);
  const needsOpener = b.turnSideId === null && b.highBid === null;
  const sides = (view.round?.sideIds ?? []).map((id) => sideOf(view, id)).filter((x) => x !== null);
  const paused = view.phase === 'paused';
  return (
    <section aria-labelledby="ctl-bid-h" className="grid content-start gap-3">
      <h2 id="ctl-bid-h" className="sr-only">
        {t('control.bid.title')}
      </h2>
      <div className="lx-board grid gap-4 rounded-lg p-4 sm:grid-cols-[minmax(9rem,auto)_minmax(0,1fr)]">
        <div className="grid content-start gap-1" aria-live="polite">
          <span className="text-xs font-semibold text-muted">{t('control.bid.high')}</span>
          <span className="lx-figure text-figure-md">{b.highBid ?? '–'}</span>
          {high ? (
            <TeamChip color={high.color} name={high.name} size="sm" className="justify-self-start" />
          ) : (
            <span className="text-sm text-muted">{t('control.bid.none')}</span>
          )}
          <span className="lx-num text-xs text-muted">{t('control.bid.max', { max })}</span>
        </div>
        {paused ? (
          <p className="self-center text-sm font-semibold">{t('control.bid.paused')}</p>
        ) : needsOpener ? (
          <div className="grid content-start gap-2">
            <p className="text-sm font-semibold">{t('control.bid.chooseOpener')}</p>
            <div className="flex flex-wrap gap-2">
              {sides.map((x) => (
                <Button
                  key={x.id}
                  busy={isBusy(`opener:${x.id}`)}
                  onClick={() => void run({ type: 'bidding.setOpener', sideId: x.id }, `opener:${x.id}`)}
                >
                  {t('control.bid.opens', { side: x.name })}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <BidEntry
            key={`${String(b.turnSideId)}-${String(b.history.length)}`}
            view={view}
            run={run}
            isBusy={isBusy}
            entryRef={entryRef}
            refocusRef={refocusRef}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <AwardDialog view={view} run={run} />
        <Button
          size="sm"
          variant="primary"
          disabled={b.highBid === null || paused}
          busy={isBusy('bidding.close')}
          aria-keyshortcuts="N"
          onClick={() => void run({ type: 'bidding.close' }, 'bidding.close')}
        >
          {t('control.a.bidding.close')}
          <span aria-hidden className="hidden lg:inline-flex">
            <Kbd>N</Kbd>
          </span>
        </Button>
      </div>
      <Ladder view={view} events={events} />
    </section>
  );
}
