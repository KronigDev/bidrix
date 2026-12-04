import { createContext, useContext, type ReactNode } from 'react';
import type { SocketFactory } from './socket.ts';

/**
 * Austauschbare Socket-Fabrik für Spielansichten (Spieler, Regie, Präsentation).
 * Ohne Provider gilt die echte Socket.IO-Verbindung; Tests reichen einen FakeSocket herein.
 */
const SocketFactoryContext = createContext<SocketFactory | undefined>(undefined);

export function SocketFactoryProvider({
  factory,
  children,
}: {
  factory: SocketFactory | undefined;
  children: ReactNode;
}) {
  return <SocketFactoryContext value={factory}>{children}</SocketFactoryContext>;
}

/** `undefined` = Standardfabrik aus `socket.ts`. Als `opts.connect` an `useGameSocket` weitergeben. */
export function useSocketFactory(): SocketFactory | undefined {
  return useContext(SocketFactoryContext);
}
