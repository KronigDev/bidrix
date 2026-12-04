import type { HostView } from '@bidrix/game-engine';
import { useTranslation } from 'react-i18next';
import type { GameEvent } from '../../lib/socket.ts';

export function ControlLog({ events, view }: { events: GameEvent[]; view: HostView }) {
  const { t, i18n } = useTranslation();
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const name = (id: unknown) => view.players.find((p) => p.id === id)?.name ?? '';
  const recent = events.slice(-30).reverse();
  return (
    <section aria-labelledby="log-h" className="grid gap-2">
      <h2 id="log-h" className="text-sm font-semibold">
        {t('control.log')}
      </h2>
      {recent.length === 0 ? (
        <p className="text-sm text-muted">{t('control.noLog')}</p>
      ) : (
        <ol role="log" className="grid max-h-72 gap-1 overflow-y-auto text-[0.8125rem]">
          {recent.map((e, i) => {
            const data = (e.data ?? {}) as Record<string, unknown>;
            const at = typeof e.at === 'number' ? fmt.format(new Date(e.at)) : '';
            const delta =
              typeof data.delta === 'number'
                ? data.delta > 0
                  ? `+${String(data.delta)}`
                  : String(data.delta)
                : '';
            return (
              <li key={`${String(e.at)}-${String(i)}`} className="flex gap-2">
                <span className="lx-num shrink-0 font-mono text-xs leading-5 text-faint">{at}</span>
                <span>
                  {t(`control.ev.${e.type.replaceAll('.', '_')}`, {
                    defaultValue: e.type,
                    name: name(data.playerId),
                    text:
                      typeof data.text === 'string'
                        ? data.text
                        : (view.round?.attempts.find((a) => a.id === data.attemptId)?.text ?? '…'),
                    points: typeof data.points === 'number' ? data.points : '',
                    delta,
                    type: e.type,
                  })}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
