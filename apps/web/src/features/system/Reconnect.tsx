import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ConnStatus } from '../../lib/socket.ts';
import { Button, buttonClass, Spinner } from '../../ui/index.ts';

/** Schmale Statusleiste bei kurzen Unterbrechungen (die Ansicht bleibt bedienbar sichtbar). */
export function ConnectionBar({ status }: { status: ConnStatus }) {
  const { t } = useTranslation();
  if (status !== 'reconnecting' && status !== 'connecting') return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-1.5 text-sm font-medium text-warning"
    >
      {status === 'reconnecting' ? <WifiOff aria-hidden className="size-4" strokeWidth={1.5} /> : <Spinner />}
      {t(`realtime.${status}`)}
    </div>
  );
}

/** Endzustände: Raum zu, entfernt, ersetzt, kein Zugriff – mit klarem nächsten Schritt. */
export function ConnectionEnd({ status }: { status: ConnStatus }) {
  const { t } = useTranslation();
  if (status !== 'closed' && status !== 'kicked' && status !== 'replaced' && status !== 'denied') return null;
  return (
    <section role="alert" className="mx-auto grid max-w-md gap-4 px-6 py-24 text-center">
      <p className="text-lg font-semibold">{t(`realtime.${status}`)}</p>
      <div className="flex justify-center gap-2">
        {status === 'replaced' ? (
          <Button
            variant="primary"
            onClick={() => {
              window.location.reload();
            }}
          >
            {t('realtime.reload')}
          </Button>
        ) : null}
        <Link to="/" className={buttonClass('secondary', 'md')}>
          {t('realtime.home')}
        </Link>
      </div>
    </section>
  );
}
