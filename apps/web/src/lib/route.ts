/** Where the app is lives in the URL's hash, so every screen can be reloaded, bookmarked and shared. */
export type Route =
  | { name: 'home'; /** An address to grade, already typed. */ url?: string }
  | { name: 'run'; runId: string }
  | { name: 'report'; runId: string };

const ID = '[0-9a-f-]{36}';
const RUN = new RegExp(`^#/runs/(${ID})$`);
const REPORT = new RegExp(`^#/reports/(${ID})$`);
const HOME = '#/?';

export function parseRoute(hash: string): Route {
  const run = RUN.exec(hash);
  if (run?.[1]) return { name: 'run', runId: run[1] };
  const report = REPORT.exec(hash);
  if (report?.[1]) return { name: 'report', runId: report[1] };
  const url = hash.startsWith(HOME) ? new URLSearchParams(hash.slice(HOME.length)).get('url') : null;
  return url ? { name: 'home', url } : { name: 'home' };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return route.url ? `${HOME}${new URLSearchParams({ url: route.url }).toString()}` : '#/';
    case 'run':
      return `#/runs/${route.runId}`;
    case 'report':
      return `#/reports/${route.runId}`;
  }
}
