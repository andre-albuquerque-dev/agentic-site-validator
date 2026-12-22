import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

/** What the server allows: local addresses (ADR-0034) and Claude (ADR-0040); without an answer, the safe defaults. */
interface Config {
  allowLocal?: boolean;
  claude?: boolean;
}
const config: Config = await fetch('/api/config')
  .then((r) => (r.ok ? (r.json() as Promise<Config>) : {}))
  .catch(() => ({}));

createRoot(root).render(
  <StrictMode>
    <App
      initialHash={window.location.hash}
      allowLocal={config.allowLocal === true}
      allowClaude={config.claude === true}
    />
  </StrictMode>,
);
