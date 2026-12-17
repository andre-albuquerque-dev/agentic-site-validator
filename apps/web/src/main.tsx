import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

/** What the server allows, such as local addresses (ADR-0034); without an answer, the safe defaults. */
const config: { allowLocal?: boolean } = await fetch('/api/config')
  .then((r) => (r.ok ? (r.json() as Promise<{ allowLocal?: boolean }>) : {}))
  .catch(() => ({}));

createRoot(root).render(
  <StrictMode>
    <App initialHash={window.location.hash} allowLocal={config.allowLocal === true} />
  </StrictMode>,
);
