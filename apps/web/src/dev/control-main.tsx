// Nur Entwicklung: Regiepult mit Beispieldaten (dev/control.html), für Sichtprüfung und Screenshots ohne Server.
// ?scene=thinking|bidding|proving|resolution, ?theme=light|dark.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { createQueryClient, Providers } from '../app/providers.tsx';
import { ControlDemo } from './ControlDemo.tsx';

const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') localStorage.setItem('bidrix.theme', theme);

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');
createRoot(root).render(
  <StrictMode>
    <Providers client={createQueryClient()}>
      <ControlDemo />
    </Providers>
  </StrictMode>,
);
