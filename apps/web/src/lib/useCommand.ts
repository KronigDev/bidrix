import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommandAck } from '@bidrix/shared';
import { errorMessage } from './errors.ts';
import type { Command } from './socket.ts';
import { toast } from '../ui/index.ts';

interface Flight {
  /** Eindeutig je Sendung: ein spätes ACK gibt nur die eigene Sperre frei. */
  token: symbol;
  /** Zustandsversion beim Senden (`undefined` ohne Spielzustand). */
  version: number | undefined;
}

/**
 * Sendet Kommandos, sperrt je Schlüssel und meldet Fehler lokalisiert. Die Sperre endet mit dem ACK – oder schon,
 * sobald ein Zustand mit höherer Version als beim Senden ankommt: Der Server sendet den neuen Zustand vor dem ACK,
 * und ein Tastendruck auf die sichtbar aktualisierte Ansicht darf nicht still verloren gehen.
 */
export function useCommand(send: (c: Command) => Promise<CommandAck>, version?: number) {
  const { t } = useTranslation();
  const inflight = useRef(new Map<string, Flight>());
  const current = useRef(version);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const publish = useCallback(() => {
    setBusy(new Set(inflight.current.keys()));
  }, []);

  useLayoutEffect(() => {
    current.current = version;
    if (version === undefined) return;
    let released = false;
    for (const [key, f] of inflight.current) {
      if (f.version !== undefined && version > f.version) {
        inflight.current.delete(key);
        released = true;
      }
    }
    if (released) publish();
  }, [version, publish]);

  /** Wie `run`, liefert aber die Bestätigung; `null`, wenn unter dem Schlüssel schon etwas läuft (nichts gesendet). */
  const runAck = useCallback(
    async (command: Command, key: string = command.type): Promise<CommandAck | null> => {
      if (inflight.current.has(key)) return null;
      const token = Symbol(key);
      inflight.current.set(key, { token, version: current.current });
      publish();
      try {
        const ack = await send(command);
        if (!ack.ok) toast(errorMessage(t, { code: ack.error }), 'danger');
        return ack;
      } finally {
        if (inflight.current.get(key)?.token === token) {
          inflight.current.delete(key);
          publish();
        }
      }
    },
    [send, t, publish],
  );
  const run = useCallback(
    async (command: Command, key?: string): Promise<boolean> => (await runAck(command, key))?.ok === true,
    [runAck],
  );
  return { run, runAck, isBusy: (key: string) => busy.has(key) };
}
