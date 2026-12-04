import { useEffect, useMemo } from 'react';
import { useLocation, useParams } from 'react-router';
import { Stage } from './Stage.tsx';
import { useStageLink } from './stageLink.ts';
import { parseStageOptions } from './stageOptions.ts';

/** Im OBS-Modus darf hinter der Tafel nichts gemalt werden – auch nicht der Seitenhintergrund. */
function useTransparentPage(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const targets = [document.documentElement.style, document.body.style];
    const before = targets.map((s) => s.backgroundColor);
    for (const s of targets) s.backgroundColor = 'transparent';
    return () => {
      targets.forEach((s, i) => {
        s.backgroundColor = before[i] ?? '';
      });
    };
  }, [on]);
}

/** Präsentationsansicht (`/display/:token`): 16:9-Bühne für OBS, Beamer und Fernseher. */
export function DisplayPage() {
  const { token = '' } = useParams();
  const { search } = useLocation();
  const options = useMemo(() => parseStageOptions(search), [search]);
  const { info, socket, message } = useStageLink('display', token);
  useTransparentPage(options.transparent);
  const room = info
    ? {
        name: info.roomName,
        code: info.code,
        joinUrl: info.joinUrl,
        qrSrc: `/api/display/${encodeURIComponent(token)}/qr.svg`,
      }
    : null;
  return (
    <Stage
      variant="display"
      view={socket.view}
      status={socket.status}
      serverOffsetMs={socket.serverOffsetMs}
      options={options}
      room={room}
      message={message}
    />
  );
}
