import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './index.css';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.DEV) {
  // Handy for debugging from the console and for browser tests.
  Promise.all([import('./audio/engine'), import('./state/store')]).then(([a, s]) => {
    Object.assign(window, { __cantor: { engine: a.engine, usePlayer: a.usePlayer, useStore: s.useStore } });
  });
}
