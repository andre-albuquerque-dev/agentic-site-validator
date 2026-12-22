import { startTransition, useCallback, useEffect, useState } from 'react';
import { Footer } from './components/ui.tsx';
import { CopyProvider } from './i18n/copy.tsx';
import { loadCopy, rememberLanguage } from './i18n/language.ts';
import type { Copy, Language } from './i18n/types.ts';
import { parseRoute, type Route } from './lib/route.ts';
import { Home } from './screens/Home.tsx';
import { Live } from './screens/Live.tsx';
import { ReportScreen } from './screens/ReportScreen.tsx';

/** A hash that is not a route, such as `#problem-dom.page-title`, is an anchor on the current screen. */
export function isRoute(hash: string): boolean {
  return hash === '' || hash === '#' || hash.startsWith('#/');
}

function useRoute(initialHash: string): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(initialHash));
  useEffect(() => {
    const onHash = () => {
      const { hash } = window.location;
      if (isRoute(hash)) {
        setRoute(parseRoute(hash));
        window.scrollTo(0, 0);
      } else {
        document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
    };
  }, []);
  return route;
}

export function App({
  copy: initialCopy,
  initialHash = '',
  allowLocal = false,
  allowClaude = false,
}: {
  /** The words the app starts with; the other language loads when someone asks for it. */
  copy: Copy;
  initialHash?: string;
  allowLocal?: boolean;
  allowClaude?: boolean;
}) {
  const route = useRoute(initialHash);
  const [copy, setCopy] = useState(initialCopy);
  const setLanguage = useCallback((language: Language) => {
    rememberLanguage(language);
    void loadCopy(language).then((next) => {
      // Every text on the screen changes at once: a transition keeps the page answering meanwhile.
      startTransition(() => {
        setCopy(next);
      });
    });
  }, []);
  return (
    <CopyProvider copy={copy} setLanguage={setLanguage}>
      {route.name === 'run' && <Live runId={route.runId} />}
      {route.name === 'report' && <ReportScreen runId={route.runId} />}
      {route.name === 'home' && (
        <Home key={route.url ?? ''} url={route.url} allowLocal={allowLocal} allowClaude={allowClaude} />
      )}
      <Footer />
    </CopyProvider>
  );
}
