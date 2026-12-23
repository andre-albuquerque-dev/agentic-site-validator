/**
 * What a capture reads inside the page: timing, scripts and the DOM. Each
 * function runs in the browser through `evaluate`, so it is self-contained: no
 * imports and no closures over this module. The layout probes are in
 * in-page-layout.ts.
 */
import type { Steps } from '../browser/natives.ts';

export interface PageTiming {
  timeToFirstByteMs?: number;
  domContentLoadedMs?: number;
  loadMs?: number;
  firstContentfulPaintMs?: number;
  largestContentfulPaintMs?: number;
  cumulativeLayoutShift?: number;
}

/** Navigation and paint timing, the latest LCP and the layout shifts so far; what the engine does not report stays out. */
export function* readTiming(): Steps<PageTiming> {
  const timing: PageTiming = {};
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (navigation) {
    if (navigation.responseStart > 0) timing.timeToFirstByteMs = navigation.responseStart;
    if (navigation.domContentLoadedEventEnd > 0)
      timing.domContentLoadedMs = navigation.domContentLoadedEventEnd;
    if (navigation.loadEventEnd > 0) timing.loadMs = navigation.loadEventEnd;
  }
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  if (fcp) timing.firstContentfulPaintMs = fcp.startTime;
  const supports = (type: string) => PerformanceObserver.supportedEntryTypes.includes(type);
  const watch = (type: string) => {
    const lists: PerformanceEntry[][] = [];
    const observer = new PerformanceObserver((list) => {
      lists[lists.length] = list.getEntries();
    });
    if (supports(type)) observer.observe({ type, buffered: true });
    return { lists, observer };
  };
  const painted = watch('largest-contentful-paint');
  const shifted = watch('layout-shift');
  // Buffered entries arrive in a task after observe.
  yield 0;
  painted.observer.disconnect();
  shifted.observer.disconnect();
  const last = painted.lists.flat().at(-1);
  if (last) timing.largestContentfulPaintMs = last.startTime;
  if (supports('layout-shift')) {
    timing.cumulativeLayoutShift = (
      shifted.lists.flat() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]
    )
      .filter((s) => !s.hadRecentInput)
      .reduce((sum, s) => sum + s.value, 0);
  }
  return timing;
}

export interface ScriptTime {
  url: string;
  totalMs: number;
  longestMs: number;
}

/**
 * Main-thread time by script, from the long animation frames the browser
 * buffered (W3C Long Animation Frames API: frames over 50 ms, with the
 * scripts that ran in them). Null where the browser does not report them,
 * which is everywhere but Chromium.
 */
export function* readScripts(max: number): Steps<{ scripts: ScriptTime[]; total: number } | null> {
  if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return null;
  type Frame = PerformanceEntry & { scripts: { sourceURL: string; duration: number }[] };
  const lists: Frame[][] = [];
  const observer = new PerformanceObserver((list) => {
    lists[lists.length] = list.getEntries() as Frame[];
  });
  observer.observe({ type: 'long-animation-frame', buffered: true });
  // Buffered entries arrive in a task after observe.
  yield 0;
  observer.disconnect();
  const byUrl = new Map<string, ScriptTime>();
  for (const { sourceURL, duration } of lists.flat().flatMap((frame) => frame.scripts)) {
    if (!sourceURL) continue;
    const time = byUrl.get(sourceURL) ?? { url: sourceURL, totalMs: 0, longestMs: 0 };
    time.totalMs += duration;
    time.longestMs = Math.max(time.longestMs, duration);
    byUrl.set(sourceURL, time);
  }
  const scripts = [...byUrl.values()]
    .map((s) => ({ ...s, totalMs: Math.round(s.totalMs), longestMs: Math.round(s.longestMs) }))
    .sort((a, b) => b.totalMs - a.totalMs);
  return { scripts: scripts.slice(0, max), total: scripts.length };
}

/**
 * The DOM after readiness, serialized without what may hold personal data:
 * form values, textarea text, selected options and inline script bodies.
 * Structured data (JSON-LD) stays, since the DOM agent validates it.
 */
export function serializeDom(maxChars: number): { html: string; capped: boolean } {
  const root = document.documentElement.cloneNode(true) as HTMLElement;
  for (const field of root.querySelectorAll('input, textarea, option')) {
    field.removeAttribute('value');
    field.removeAttribute('selected');
    if (field.tagName === 'TEXTAREA') field.textContent = '';
  }
  // Removing the text nodes, not assigning `textContent`: a page that requires Trusted Types
  // (YouTube, Google's sites) refuses any assignment to a script's text, even on a detached copy.
  for (const script of root.querySelectorAll('script:not([type="application/ld+json"])'))
    script.replaceChildren();
  const html = `<!DOCTYPE html>${root.outerHTML}`;
  return { html: html.slice(0, maxChars), capped: html.length > maxChars };
}
