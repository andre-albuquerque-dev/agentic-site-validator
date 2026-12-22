/**
 * The performance agent's checks on its live sessions (stage 8b):
 * performance.inp from the safe interactions on a phone's slowed CPU, and
 * performance.scroll-growth from a bounded infinite scroll. The numbers are
 * the browser's own: Event Timing and Long Animation Frames for an
 * interaction, the DevTools protocol for DOM nodes and the JavaScript heap.
 *
 * With fewer than 50 interactions, a page's INP is its slowest interaction
 * (web.dev, INP), so the slowest is judged. It is confirmed when the same
 * control is just as slow again in the same session.
 */
import { requireCheck } from '../checks/catalog.ts';
import { judgeValue } from '../checks/judge.ts';
import type { EventRecord, FrameRecord, InteractionTimings } from '../capture/in-page-performance.ts';
import { compact } from '../core/compact.ts';
import type { Evidence } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, type Problem, type Source } from './conclude.ts';

const checks = {
  inp: requireCheck('performance.inp'),
  scroll: requireCheck('performance.scroll-growth'),
};

/** How many times slower the phone session's CPU runs: Lighthouse's mobile preset simulates 4. */
export const CPU_SLOWDOWN = 4;
/** Scroll steps to the end of the page: enough to see a feed grow, not a crawl. */
export const SCROLL_STEPS = 5;
/** DOM nodes a page can hold after scrolling before the size is worth reporting (Lighthouse warns at 1,400). */
export const MAX_SCROLLED_NODES = 3_000;
/** JavaScript heap growth over the scroll, after garbage collection, worth reporting. */
export const MAX_HEAP_GROWTH_BYTES = 8 * 1024 * 1024;

export interface Interaction {
  /** What the slowest event of the interaction was, such as `pointerup` or `click`. */
  name: string;
  /** The control's short selector, and its path to tap it again. */
  selector?: string;
  path?: string;
  durationMs: number;
  inputDelayMs: number;
  processingMs: number;
  presentationMs: number;
  /** The script that ran longest in the frames the interaction spans. */
  script?: { source: string; invoker: string; durationMs: number };
}

const round = (ms: number) => Math.max(0, Math.round(ms));

function scriptDuring(frames: readonly FrameRecord[], start: number, end: number): Interaction['script'] {
  const scripts = frames
    .filter((f) => f.startMs < end && f.startMs + f.durationMs > start)
    .flatMap((f) => f.scripts);
  const [longest] = [...scripts].sort((a, b) => b.durationMs - a.durationMs);
  return longest && longest.durationMs > 0
    ? { ...longest, durationMs: round(longest.durationMs) }
    : undefined;
}

/** The slowest event of an interaction: it sets the interaction's duration. */
const slowestOf = (events: readonly EventRecord[]) =>
  events.reduce((a, b) => (b.durationMs > a.durationMs ? b : a));

/**
 * One interaction from its events. Its duration is its slowest event's. The
 * phases span every event of it that starts with or after that one, as the
 * web-vitals attribution build measures them: a tap's pointerup is often the
 * slowest event, and the click handler that runs after it, before the paint,
 * is its processing, not its presentation.
 */
function interactionOf(events: readonly EventRecord[], frames: readonly FrameRecord[]): Interaction {
  const slowest = slowestOf(events);
  const end = slowest.startMs + slowest.durationMs;
  const frame = events.filter((e) => e.startMs >= slowest.startMs);
  const processingStart = Math.min(...frame.map((e) => e.processingStartMs));
  const processingEnd = Math.max(...frame.map((e) => e.processingEndMs));
  const { selector, path } = slowest.selector ? slowest : (events.find((e) => e.selector) ?? slowest);
  const script = scriptDuring(frames, slowest.startMs, end);
  return {
    name: slowest.name,
    ...compact({ selector, path }),
    durationMs: round(slowest.durationMs),
    inputDelayMs: round(processingStart - slowest.startMs),
    processingMs: round(processingEnd - processingStart),
    presentationMs: round(end - processingEnd),
    ...(script ? { script } : {}),
  };
}

/** The page's interactions, slowest first. */
export function interactionsOf({ events, frames }: InteractionTimings): Interaction[] {
  return [...Map.groupBy(events, (e) => e.interactionId).values()]
    .map((group) => interactionOf(group, frames))
    .sort((a, b) => b.durationMs - a.durationMs);
}

type Phase = 'inputDelayMs' | 'processingMs' | 'presentationMs';
const PHASE_NAMES: Record<Phase, string> = {
  inputDelayMs: 'input delay',
  processingMs: 'processing',
  presentationMs: 'presentation delay',
};
/** What fixes the phase that dominates (performance-diagnosis). */
const PHASE_FIX: Record<Phase, string> = {
  inputDelayMs:
    'Other work holds the main thread when the visitor taps: split long tasks and defer scripts that are not needed yet.',
  processingMs:
    'The handler does too much before the page can paint: show the change first, and move the rest after it, with a yield (scheduler.yield or setTimeout) or into a worker.',
  presentationMs:
    'The page takes long to paint the change: update fewer elements at once, and avoid layout work on large parts of the page.',
};

export function dominantPhase(i: Interaction): Phase {
  const phases: Phase[] = ['inputDelayMs', 'processingMs', 'presentationMs'];
  return phases.reduce((a, b) => (i[b] > i[a] ? b : a));
}

/** Whether an interaction is over the INP threshold's good limit. */
export function isSlow(interaction: Interaction): boolean {
  const threshold = checks.inp.threshold;
  return threshold !== undefined && judgeValue(threshold, interaction.durationMs) !== 'passed';
}

export interface InteractionRun {
  /** The safe interactions the session made. */
  actions: number;
  interactions: Interaction[];
  /** The slowest control tapped again, when it was slow the first time. */
  again?: Interaction;
}

function inpProblem(worst: Interaction, device: string): Problem {
  const phase = dominantPhase(worst);
  const where = worst.selector ?? 'a control';
  const evidence: Evidence[] = [
    ...(worst.selector ? [{ kind: 'selector' as const, selector: worst.selector }] : []),
    {
      kind: 'note',
      text: `${worst.name}: input delay ${String(worst.inputDelayMs)} ms, processing ${String(worst.processingMs)} ms, presentation delay ${String(worst.presentationMs)} ms`,
    },
    ...(worst.script
      ? [
          {
            kind: 'note' as const,
            text: `Longest script: ${worst.script.invoker || 'a script'} in ${worst.script.source || 'the page'} (${String(worst.script.durationMs)} ms)`,
          },
        ]
      : []),
  ];
  return {
    title: `The page is slow to answer a tap on ${where} on the ${device}`,
    description: `After the tap, nothing changes on the screen for a while, so the page feels stuck. Most of the wait is the ${PHASE_NAMES[phase]}. Measured on a CPU ${String(CPU_SLOWDOWN)} times slower than this machine's, as a mid-range phone; a lab measure, not the page's field INP.`,
    recommendation: PHASE_FIX[phase],
    evidence,
  };
}

/**
 * The least duration Event Timing records (its `durationThreshold` floor):
 * an interaction answered faster leaves no entry.
 */
export const EVENT_TIMING_MIN_MS = 16;

export function analyzeInteractions(run: InteractionRun, source: Source): Analysis {
  const check = checks.inp;
  const [worst] = run.interactions;
  if (run.actions === 0)
    return notApplicable(check, source, 'the page has no control the safe interactions could use');
  const measurements = [
    { name: 'interactions', value: run.interactions.length, unit: 'count' },
    { name: 'CPU slowdown', value: CPU_SLOWDOWN, unit: 'ratio' },
  ];
  if (!worst) {
    // The clicks happened, so no entry means each one answered under the floor: the best case.
    const quick = conclude(check, source, { problems: [], measurements });
    const reason = `each of the ${String(run.actions)} safe interactions answered in under ${String(EVENT_TIMING_MIN_MS)} ms, the least the browser's Event Timing records`;
    return { ...quick, report: { ...quick.report, reason } };
  }
  const analysis = conclude(check, source, {
    value: worst.durationMs,
    problems: isSlow(worst) ? [inpProblem(worst, source.device)] : [],
    measurements,
  });
  return confirmAgain(analysis, run.again);
}

/** The finding is confirmed when the control is slow again; otherwise it stays possible, and says so. */
function confirmAgain(analysis: Analysis, again: Interaction | undefined): Analysis {
  if (!again || analysis.findings.length === 0) return analysis;
  const slowAgain = isSlow(again);
  const note = slowAgain
    ? ` Tapped again, it took ${String(again.durationMs)} ms.`
    : ` Tapped again, it took ${String(again.durationMs)} ms, within the limit.`;
  const findings = analysis.findings.map((f) => ({
    ...f,
    confidence: slowAgain ? ('confirmed' as const) : f.confidence,
    description: `${f.description}${note}`.slice(0, 600),
  }));
  return {
    report: { ...analysis.report, ...(slowAgain ? { confidence: 'confirmed' as const } : {}) },
    findings,
  };
}

export interface ScrollStep {
  domNodes: number;
  heapBytes: number;
  /** Elements the page added since the first step, kept or not. */
  added: number;
}

const MB = 1024 * 1024;

export function analyzeScroll(steps: readonly ScrollStep[], source: Source): Analysis {
  const check = checks.scroll;
  const [first] = steps;
  const last = steps.at(-1);
  if (!first || !last || steps.length < 2)
    return inconclusive(check, source, 'the page could not be scrolled');
  if (last.added === 0) return notApplicable(check, source, 'the page added nothing as it scrolled');
  const added = last.domNodes - first.domNodes;
  const growth = last.heapBytes - first.heapBytes;
  const everyStep = steps.slice(1).every((s, i) => s.heapBytes > (steps[i]?.heapBytes ?? Infinity));
  const nodes = `DOM nodes per step: ${steps.map((s) => String(s.domNodes)).join(' → ')}`;
  const heap = `JavaScript heap per step: ${steps.map((s) => `${(s.heapBytes / MB).toFixed(1)} MB`).join(' → ')}`;
  const problems: Problem[] = [];
  if (last.domNodes > MAX_SCROLLED_NODES && added > 0) {
    problems.push({
      title: 'The feed keeps every item it has shown as it scrolls',
      description: `After ${String(steps.length - 1)} scrolls the page holds ${String(last.domNodes)} DOM nodes, ${String(added)} more than at the start, and keeps growing. Every node costs memory and slows each layout, so a long visit gets slower and slower.`,
      recommendation:
        'Keep a window of the feed in the DOM: remove or recycle the items far above the screen (list virtualization), and keep their data, not their elements.',
      evidence: [{ kind: 'note', text: nodes }],
    });
  }
  if (growth > MAX_HEAP_GROWTH_BYTES && everyStep) {
    problems.push({
      title: 'Memory grows at every scroll and is never released',
      description: `The JavaScript heap grew by ${(growth / MB).toFixed(1)} MB over ${String(steps.length - 1)} scrolls, after garbage collection at every step, so the page holds on to what it loaded. On a phone, a long visit can run out of memory and reload.`,
      recommendation:
        'Release what scrolled away: drop the data and listeners of items that left the screen, and look for caches that only grow (Chrome DevTools, Memory panel).',
      evidence: [{ kind: 'note', text: heap }],
    });
  }
  return conclude(check, source, {
    problems,
    measurements: [
      { name: 'DOM nodes after scrolling', value: last.domNodes, unit: 'count' },
      { name: 'heap growth', value: Math.round(growth / 1024), unit: 'KB' },
      { name: 'scroll steps', value: steps.length - 1, unit: 'count' },
    ],
  });
}
