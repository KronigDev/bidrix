import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommandAck } from '@bidrix/shared';
import { errorMessage } from '../../lib/errors.ts';
import type { Command } from '../../lib/socket.ts';
import { toast } from '../../ui/index.ts';

/** Sendet Kommandos, sperrt bis zum ACK (je Schlüssel) und meldet Fehler lokalisiert. */
export function useCommand(send: (c: Command) => Promise<CommandAck>) {
  const { t } = useTranslation();
  const inflight = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  /** Wie `run`, liefert aber die Bestätigung; `null`, wenn unter dem Schlüssel schon etwas läuft (nichts gesendet). */
  const runAck = useCallback(
    async (command: Command, key: string = command.type): Promise<CommandAck | null> => {
      if (inflight.current.has(key)) return null;
      inflight.current.add(key);
      setBusy(new Set(inflight.current));
      try {
        const ack = await send(command);
        if (!ack.ok) toast(errorMessage(t, { code: ack.error }), 'danger');
        return ack;
      } finally {
        inflight.current.delete(key);
        setBusy(new Set(inflight.current));
      }
    },
    [send, t],
  );
  const run = useCallback(
    async (command: Command, key?: string): Promise<boolean> => (await runAck(command, key))?.ok === true,
    [runAck],
  );
  return { run, runAck, isBusy: (key: string) => busy.has(key) };
}
