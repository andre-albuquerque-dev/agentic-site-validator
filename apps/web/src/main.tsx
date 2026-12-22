import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { loadCopy, preferredLanguage, storedLanguage } from './i18n/language.ts';
import './styles/fonts.css';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

/** What the server allows: local addresses (ADR-0034) and Claude (ADR-0040); without an answer, the safe defaults. */
interface Config {
  allowLocal?: boolean;
  claude?: boolean;
}

const askConfig = async (): Promise<Config> => {
  try {
    const response = await fetch('/api/config');
    return response.ok ? ((await response.json()) as Config) : {};
  } catch {
    return {};
  }
};

const [config, copy] = await Promise.all([
  askConfig(),
  loadCopy(preferredLanguage(storedLanguage(), navigator.languages)),
]);

createRoot(root).render(
  <StrictMode>
    <App
      copy={copy}
      initialHash={window.location.hash}
      allowLocal={config.allowLocal === true}
      allowClaude={config.claude === true}
    />
  </StrictMode>,
);
