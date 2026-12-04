// Nur Entwicklung: Einstieg der Komponentengalerie (dev/ui.html). Nicht Teil des Produktions-Builds, der nur
// index.html bündelt. Thema per ?theme=light|dark.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/app.css';
import { Gallery } from './Gallery.tsx';

const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;

const root = document.getElementById('root');
if (!root) throw new Error('#root fehlt');
createRoot(root).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
