/**
 * In-page probes of the performance agent's live sessions (stage 8b): the
 * browser's own Event Timing and Long Animation Frames entries, read around
 * the safe interactions. `observeInteractions` starts recording and
 * `readInteractions` returns what was recorded and stops. They run in the
 * page, so they are self-contained apart from the helpers they receive.
 * Recording only observes: it never acts on the page.
 */
import type { VisualHelpers } from './in-page-visual.ts';

/** One Event Timing entry that belongs to an interaction. */
export interface EventRecord {
  /** The interaction it belongs to: a tap's pointerdown, pointerup and click share one. */
  interactionId: number;
  name: string;
  startMs: number;
  durationMs: number;
  processingStartMs: number;
  processingEndMs: number;
  /** The element the event reached, when it is still in the page: its short selector, and its path to tap it again. */
  selector?: string;
  path?: string;
}

/** A script that ran in a long animation frame. */
export interface FrameScript {
  source: string;
  invoker: string;
  durationMs: number;
}

/** One long animation frame: 50 ms or more of work before the next paint. */
export interface FrameRecord {
  startMs: number;
  durationMs: number;
  scripts: FrameScript[];
}

export interface InteractionTimings {
  events: EventRecord[];
  frames: FrameRecord[];
  /** Whether the browser reports long animation frames (Chromium 123 and later). */
  framesSupported: boolean;
}

/** Starts recording; the entries wait on the window under a symbol, so no name is taken. */
export function observeInteractions(_: null, h: VisualHelpers): boolean {
  const key = Symbol.for('agentic-site-validator.interactions');
  const store: InteractionTimings & { observers: PerformanceObserver[] } = {
    events: [],
    frames: [],
    framesSupported: PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'),
    observers: [],
  };
  const events = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceEventTiming[]) {
      if (!entry.interactionId || store.events.length >= 500) continue;
      const target = entry.target instanceof Element && entry.target.isConnected ? entry.target : undefined;
      store.events.push({
        interactionId: entry.interactionId,
        name: entry.name,
        startMs: entry.startTime,
        durationMs: entry.duration,
        processingStartMs: entry.processingStart,
        processingEndMs: entry.processingEnd,
        ...(target ? { selector: h.selectorOf(target), path: h.pathOf(target) } : {}),
      });
    }
  });
  // durationThreshold is in Event Timing, not yet in TypeScript's DOM types.
  events.observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit);
  store.observers.push(events);
  if (store.framesSupported) {
    const frames = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (store.frames.length >= 200) break;
        const scripts =
          (entry as unknown as { scripts?: { sourceURL?: string; invoker?: string; duration?: number }[] })
            .scripts ?? [];
        store.frames.push({
          startMs: entry.startTime,
          durationMs: entry.duration,
          scripts: scripts.slice(0, 10).map((s) => ({
            source: (s.sourceURL ?? '').slice(0, 300),
            invoker: (s.invoker ?? '').slice(0, 120),
            durationMs: s.duration ?? 0,
          })),
        });
      }
    });
    frames.observe({ type: 'long-animation-frame' });
    store.observers.push(frames);
  }
  Object.defineProperty(window, key, { value: store, configurable: true });
  return true;
}

/** What was recorded since `observeInteractions`; recording stops and leaves nothing behind. */
export function readInteractions(): InteractionTimings {
  const key = Symbol.for('agentic-site-validator.interactions');
  const store = (
    window as unknown as Record<symbol, InteractionTimings & { observers?: PerformanceObserver[] }>
  )[key];
  if (!store) return { events: [], frames: [], framesSupported: false };
  for (const observer of store.observers ?? []) {
    // Entries the browser has queued but not yet delivered.
    const pending = observer.takeRecords().filter((e) => e.entryType === 'event') as PerformanceEventTiming[];
    store.events.push(
      ...pending
        .filter((entry) => entry.interactionId > 0)
        .map((entry) => ({
          interactionId: entry.interactionId,
          name: entry.name,
          startMs: entry.startTime,
          durationMs: entry.duration,
          processingStartMs: entry.processingStart,
          processingEndMs: entry.processingEnd,
        })),
    );
    observer.disconnect();
  }
  Reflect.deleteProperty(window, key);
  return { events: store.events, frames: store.frames, framesSupported: store.framesSupported };
}

/** Starts counting the elements the page adds, such as a feed's next items. */
export function observeAdditions(): boolean {
  const key = Symbol.for('agentic-site-validator.additions');
  const store = { added: 0, observer: undefined as MutationObserver | undefined };
  store.observer = new MutationObserver((records) => {
    for (const record of records) {
      store.added += [...record.addedNodes].filter((n) => n.nodeType === Node.ELEMENT_NODE).length;
    }
  });
  store.observer.observe(document.documentElement, { childList: true, subtree: true });
  Object.defineProperty(window, key, { value: store, configurable: true });
  return true;
}

/** Elements the page added since `observeAdditions`; with `stop`, counting ends and leaves nothing behind. */
export function readAdditions(stop: boolean): number {
  const key = Symbol.for('agentic-site-validator.additions');
  const store = (
    window as unknown as Record<symbol, { added: number; observer?: MutationObserver } | undefined>
  )[key];
  if (!store) return 0;
  if (stop) {
    store.observer?.disconnect();
    Reflect.deleteProperty(window, key);
  }
  return store.added;
}

/** The page's full height, to scroll to its end in one step. */
export function pageHeight(): number {
  return document.documentElement.scrollHeight;
}
