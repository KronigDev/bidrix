// Nur Entwicklung: Spieleransicht mit Beispieldaten (dev/player.html), für Sichtprüfung und Screenshots ohne Server.
// ?scene=lobby|thinking|bidding-turn|bidding-wait|proving-own|proving-other|results|solo, ?theme=light|dark,
// ?tab=team (Teamliste vorauswählen ist nicht nötig – Tabs sind bedienbar).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { createQueryClient, Providers } from '../app/providers.tsx';
import { PlayerDemo } from './PlayerDemo.tsx';

const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') localStorage.setItem('bidrix.theme', theme);

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');
createRoot(root).render(
  <StrictMode>
    <Providers client={createQueryClient()}>
      <PlayerDemo />
    </Providers>
  </StrictMode>,
);
