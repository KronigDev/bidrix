// Nur Entwicklung: siehe stage-main.tsx. Die Zustände in stage-views.json hat die echte Engine erzeugt (Generator im
// Bericht zu Task 18); die Seite importiert keine Engine-Laufzeit und baut keine Verbindung auf.
import type { PublicView } from '@bidrix/game-engine';
import { useEffect, useMemo } from 'react';
import { Stage } from '../features/stage/Stage.tsx';
import { parseStageOptions } from '../features/stage/stageOptions.ts';
import data from './stage-views.json';

type SceneName = keyof typeof data.views;
const params = new URLSearchParams(location.search);
const scene = (params.get('scene') ?? 'bidding') as SceneName;
const variant = params.get('variant') === 'watch' ? 'watch' : 'display';
const bg = params.get('bg');
const raw = data.views[scene] as unknown as PublicView;

// Laufende Timer auf „jetzt“ schieben: Überlegen 2:48, Bieten 0:18, Beweisen 1:24.
const LEFT: Record<string, number> = { thinking: 168_000, bid: 18_000, proof: 84_000 };
const view: PublicView = {
  ...raw,
  timer:
    raw.timer?.running && raw.timer.deadlineAt !== null
      ? { ...raw.timer, deadlineAt: Date.now() + (LEFT[raw.timer.kind] ?? 60_000) }
      : raw.timer,
};
const qrSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.qrSvg)}`;
const room = {
  name: 'Spieleabend bei Mia',
  code: 'K7MX2Q',
  joinUrl: 'http://bidrix.lan/join/K7MX2Q',
  qrSrc,
};

// Hintergründe wie in OBS: Schachbrett (Transparenz sichtbar) oder ein unruhiges, videoartiges Bild.
const BACKGROUNDS: Record<string, string> = {
  checker: 'repeating-conic-gradient(#808080 0 25%, #c8c8c8 0 50%) 0 0 / 40px 40px',
  video:
    'radial-gradient(circle at 20% 30%, #3b6f8f 0, transparent 40%), radial-gradient(circle at 80% 70%, #c27a3a 0, transparent 45%), radial-gradient(circle at 60% 20%, #e8d7b0 0, transparent 30%), linear-gradient(160deg, #23313a, #5a4636 60%, #1b1a17)',
};

export function StageDemo() {
  const options = useMemo(() => parseStageOptions(location.search), []);
  useEffect(() => {
    const b = bg ? BACKGROUNDS[bg] : undefined;
    if (b) document.body.style.background = b;
  }, []);
  return (
    <Stage
      variant={variant}
      view={view}
      status="live"
      serverOffsetMs={0}
      options={variant === 'watch' ? { ...options, transparent: false, scale: 1 } : options}
      room={variant === 'watch' ? { name: room.name } : room}
    />
  );
}
