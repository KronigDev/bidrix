import type { HostView } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import type { GameEvent } from '../../lib/socket.ts';

/** Text eines Ereignisses im Verlauf; Namen von Seiten/Spielern und Lösungen aus der Regie-Ansicht. */
function useEventText(view: HostView) {
  const { t } = useTranslation();
  const side = (id: unknown) => view.sides.find((x) => x.id === id)?.name ?? '';
  const player = (id: unknown) => view.players.find((p) => p.id === id)?.name ?? '';
  return (e: GameEvent): string => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' ? v : '');
    const delta =
      typeof d.delta === 'number' ? (d.delta > 0 ? `+${String(d.delta)}` : `−${String(-d.delta)}`) : '';
    const attempt = (d.attempt ?? {}) as Record<string, unknown>;
    const outcome = (d.outcome ?? {}) as Record<string, unknown>;
    let key = `control.ev.${e.type.replaceAll('.', '_')}`;
    if (e.type === 'bid.passed' && d.timeout === true) key = 'control.ev.bid_passed_timeout';
    if (e.type === 'proof.judged') key = `control.ev.proof_judged_${String(d.verdict)}`;
    if (e.type === 'round.outcome') key = `control.ev.round_outcome_${String(outcome.result)}`;
    if (e.type === 'proof.submitted' && attempt.source === 'host') key = 'control.ev.proof_recorded';
    if (e.type === 'action.undone') {
      return t('control.ev.action_undone', {
        what: t(`control.undoOf.cmd.${String(d.command).replaceAll('.', '_')}`, {
          defaultValue: String(d.command),
        }),
      });
    }
    return t(key, {
      defaultValue: e.type,
      side: side(d.sideId ?? attempt.sideId ?? outcome.sideId),
      name: player(d.playerId ?? attempt.playerId),
      amount: num(d.amount),
      text: typeof d.text === 'string' ? d.text : typeof attempt.text === 'string' ? attempt.text : '…',
      answer: typeof d.answerText === 'string' ? d.answerText : '',
      strikes: num(d.strikes),
      target: num(d.target),
      bid: num(outcome.bid),
      delta,
      reason: typeof d.reason === 'string' ? d.reason : '',
    });
  };
}

export function ControlLog({ events, view }: { events: GameEvent[]; view: HostView }) {
  const { t, i18n } = useTranslation();
  const text = useEventText(view);
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const recent = events.slice(-40).reverse();
  return (
    <section aria-labelledby="log-h" className="grid min-h-0 content-start gap-2">
      <h2 id="log-h" className="text-sm font-semibold">
        {t('control.log')}
      </h2>
      {recent.length === 0 ? (
        <p className="text-sm text-muted">{t('control.noLog')}</p>
      ) : (
        <ol role="log" className="grid gap-1 text-[0.8125rem]">
          {recent.map((e, i) => (
            <li key={`${String(e.at)}-${String(recent.length - i)}`} className="flex gap-2">
              <span className="lx-num shrink-0 font-mono text-[0.6875rem] leading-5 text-faint">
                {typeof e.at === 'number' ? fmt.format(new Date(e.at)) : ''}
              </span>
              <span className="min-w-0 break-words">{text(e)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
