// Nur Entwicklung: Regie-Lobby mit Beispieldaten (dev/lobby.html), für Sichtprüfung und Screenshots ohne Server.
// Die HTTP-Routen der Lobby werden im Browser nachgebildet
// nachgebildet; so funktionieren Ziehen, Menü, Teams und Gäste wie im echten Raum. ?theme=light|dark, ?mode=solo.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { createQueryClient, Providers } from '../app/providers.tsx';
import { LobbyDemo } from './LobbyDemo.tsx';

const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') localStorage.setItem('bidrix.theme', theme);

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');
createRoot(root).render(
  <StrictMode>
    <Providers client={createQueryClient()}>
      <LobbyDemo />
    </Providers>
  </StrictMode>,
);
