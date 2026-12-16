/**
 * What a capture reads inside the page. Each function runs in the browser
 * through `evaluate`, so it is self-contained: no imports and no closures over
 * this module.
 */

export interface PageLayout {
  viewportWidth: number;
  documentWidth: number;
  documentHeight: number;
  images: {
    src: string;
    complete: boolean;
    naturalWidth: number;
    naturalHeight: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
  interactive: {
    tag: string;
    role?: string;
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
  imagesTotal: number;
  interactiveTotal: number;
}

/** Widths, images with their natural and rendered sizes, and the boxes of interactive elements. */
export function readLayout(limits: { images: number; interactive: number; text: number }): PageLayout {
  const root = document.documentElement;
  const box = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  };
  const images = [...document.images];
  const interactive = [
    ...document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])',
    ),
  ];
  return {
    viewportWidth: root.clientWidth,
    documentWidth: root.scrollWidth,
    documentHeight: root.scrollHeight,
    images: images.slice(0, limits.images).map((img) => ({
      src: img.currentSrc || img.src,
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      ...box(img),
    })),
    interactive: interactive.slice(0, limits.interactive).map((el) => {
      const role = el.getAttribute('role') ?? undefined;
      const label = el.getAttribute('aria-label') ?? (el instanceof HTMLElement ? el.innerText : '');
      const name = label.replace(/\s+/g, ' ').trim().slice(0, limits.text);
      return { tag: el.tagName.toLowerCase(), ...(role ? { role } : {}), name, ...box(el) };
    }),
    imagesTotal: images.length,
    interactiveTotal: interactive.length,
  };
}

export interface PageTiming {
  timeToFirstByteMs?: number;
  domContentLoadedMs?: number;
  loadMs?: number;
  firstContentfulPaintMs?: number;
  largestContentfulPaintMs?: number;
  cumulativeLayoutShift?: number;
}

/** Navigation and paint timing, the latest LCP and the layout shifts so far; what the engine does not report stays out. */
export async function readTiming(): Promise<PageTiming> {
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
  const buffered = (type: string) =>
    new Promise<PerformanceEntry[]>((resolve) => {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) {
        resolve([]);
        return;
      }
      const entries: PerformanceEntry[] = [];
      const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
      observer.observe({ type, buffered: true });
      // Buffered entries arrive in a task after observe.
      setTimeout(() => {
        observer.disconnect();
        resolve(entries);
      }, 0);
    });
  const [lcp, shifts] = await Promise.all([buffered('largest-contentful-paint'), buffered('layout-shift')]);
  const last = lcp.at(-1);
  if (last) timing.largestContentfulPaintMs = last.startTime;
  if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
    timing.cumulativeLayoutShift = (
      shifts as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]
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
export async function readScripts(max: number): Promise<{ scripts: ScriptTime[]; total: number } | null> {
  if (!PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) return null;
  type Frame = PerformanceEntry & { scripts: { sourceURL: string; duration: number }[] };
  const frames = await new Promise<Frame[]>((resolve) => {
    const entries: Frame[] = [];
    const observer = new PerformanceObserver((list) => entries.push(...(list.getEntries() as Frame[])));
    observer.observe({ type: 'long-animation-frame', buffered: true });
    // Buffered entries arrive in a task after observe.
    setTimeout(() => {
      observer.disconnect();
      resolve(entries);
    }, 0);
  });
  const byUrl = new Map<string, ScriptTime>();
  for (const { sourceURL, duration } of frames.flatMap((frame) => frame.scripts)) {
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
  for (const script of root.querySelectorAll('script:not([type="application/ld+json"])'))
    script.textContent = '';
  const html = `<!DOCTYPE html>${root.outerHTML}`;
  return { html: html.slice(0, maxChars), capped: html.length > maxChars };
}
