import { useMemo } from 'react';
import { useLocation, useParams } from 'react-router';
import { Stage } from './Stage.tsx';
import { useStageLink } from './stageLink.ts';
import { parseStageOptions } from './stageOptions.ts';

/** Zuschaueransicht (`/watch/:token`): dieselbe Bühne responsiv, ohne Skalierung und ohne Beitrittscode. */
export function WatchPage() {
  const { token = '' } = useParams();
  const { search } = useLocation();
  const options = useMemo(() => {
    const o = parseStageOptions(search);
    return { ...o, transparent: false, scale: 1 };
  }, [search]);
  const { info, socket, message } = useStageLink('spectator', token);
  return (
    <Stage
      variant="watch"
      view={socket.view}
      status={socket.status}
      serverOffsetMs={socket.serverOffsetMs}
      options={options}
      room={info ? { name: info.roomName } : null}
      message={message}
    />
  );
}
