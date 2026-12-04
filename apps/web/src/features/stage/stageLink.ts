import type { PublicView } from '@bidrix/game-engine';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api.ts';
import { useGameSocket, type ConnStatus } from '../../lib/socket.ts';
import { useSocketFactory } from '../../lib/socket-context.tsx';

export interface LinkInfo {
  roomId: string;
  roomName: string;
  code?: string;
  joinUrl?: string;
}

const TERMINAL: ConnStatus[] = ['closed', 'kicked', 'replaced', 'denied'];

/** Raumdaten (HTTP) und Spielstand (nur Socket) für einen Präsentations- oder Zuschauerlink. */
export function useStageLink(kind: 'display' | 'spectator', token: string) {
  const { t } = useTranslation();
  const path = kind === 'display' ? 'display' : 'spectate';
  const info = useQuery({
    queryKey: ['stage-link', path, token],
    queryFn: () => api.get<LinkInfo>(`/api/${path}/${encodeURIComponent(token)}`),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 3,
    staleTime: Infinity,
  });
  const socket = useGameSocket<PublicView>({ kind, token }, { connect: useSocketFactory() });

  useEffect(() => {
    if (!info.data) return;
    const prev = document.title;
    document.title = `${info.data.roomName} · Bidrix`;
    return () => {
      document.title = prev;
    };
  }, [info.data]);

  const message =
    info.error instanceof ApiError && info.error.status === 404
      ? t('stage.invalidLink')
      : TERMINAL.includes(socket.status)
        ? socket.status === 'denied'
          ? t('stage.invalidLink')
          : t(`realtime.${socket.status}`)
        : null;
  return { info: info.data ?? null, socket, message };
}
