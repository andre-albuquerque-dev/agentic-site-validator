import { useEffect, useState } from 'react';
import { parseRoute, type Route } from './lib/route.ts';
import { Home } from './screens/Home.tsx';
import { Live } from './screens/Live.tsx';
import { ReportScreen } from './screens/ReportScreen.tsx';

/** A hash that is not a route, such as `#incident-3`, is an anchor on the current screen. */
export function isRoute(hash: string): boolean {
  return hash === '' || hash === '#' || hash.startsWith('#/');
}

export function App({
  initialHash = '',
  allowLocal = false,
  allowClaude = false,
}: {
  initialHash?: string;
  allowLocal?: boolean;
  allowClaude?: boolean;
}) {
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
  switch (route.name) {
    case 'run':
      return <Live runId={route.runId} />;
    case 'report':
      return <ReportScreen runId={route.runId} />;
    case 'home':
      return <Home allowLocal={allowLocal} allowClaude={allowClaude} />;
  }
}
