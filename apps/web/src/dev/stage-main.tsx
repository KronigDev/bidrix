// Nur Entwicklung: Bühne mit Beispieldaten (dev/stage.html), für Sichtprüfung und Screenshots ohne Server.
// ?scene=lobby|prep|intro|thinking|bidding-open|bidding|bidding-hidden|proving|proving-hidden|resolution-success|
// resolution-failure|standings|finished|finished-tie|paused|solo-bidding|tiebreak
// ?variant=display|watch, dazu alle Bühnenoptionen (?transparent=1, ?hide=…, ?sound=1) und
// ?bg=checker|video (nur Entwicklung: Hintergrund hinter der transparenten Bühne, wie in OBS).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { createQueryClient, Providers } from '../app/providers.tsx';
import { StageDemo } from './StageDemo.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');
createRoot(root).render(
  <StrictMode>
    <Providers client={createQueryClient()}>
      <StageDemo />
    </Providers>
  </StrictMode>,
);
