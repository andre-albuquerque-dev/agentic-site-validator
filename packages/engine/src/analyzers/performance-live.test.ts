/**
 * Golden tests: performance.inp and performance.scroll-growth on recorded
 * timings, without a browser. The events follow Event Timing: a tap's
 * pointerdown, pointerup and click share an interaction ID.
 */
import { describe, expect, it } from 'vitest';
import type { EventRecord, FrameRecord } from '../capture/in-page-performance.ts';
import {
  analyzeInteractions,
  analyzeScroll,
  dominantPhase,
  interactionsOf,
  isSlow,
  MAX_HEAP_GROWTH_BYTES,
  MAX_SCROLLED_NODES,
  type Interaction,
  type ScrollStep,
} from './performance-live.ts';

const SOURCE = { id: 'live:galaxy-s25', device: 'galaxy-s25' };

const event = (over: Partial<EventRecord>): EventRecord => ({
  interactionId: 1,
  name: 'click',
  startMs: 1000,
  durationMs: 40,
  processingStartMs: 1004,
  processingEndMs: 1020,
  ...over,
});

/**
 * A tap on the slow tab, as Chromium records it: the pointerdown first; then
 * the pointerup and the click share a frame, and the click's handler holds
 * the main thread for 300 ms. The pointerup is the slowest event, and its
 * own processing is short: the click's handler is the interaction's.
 */
const SLOW_TAP: EventRecord[] = [
  event({
    name: 'pointerdown',
    startMs: 1000,
    durationMs: 24,
    processingStartMs: 1004,
    processingEndMs: 1006,
  }),
  event({
    name: 'pointerup',
    startMs: 1080,
    durationMs: 312,
    processingStartMs: 1082,
    processingEndMs: 1084,
  }),
  event({
    name: 'click',
    startMs: 1080,
    durationMs: 312,
    processingStartMs: 1085,
    processingEndMs: 1385,
    selector: '#tab-reviews',
  }),
];
const FAST_TAP: EventRecord[] = [
  event({ interactionId: 2, startMs: 3000, processingStartMs: 3002, processingEndMs: 3010, durationMs: 24 }),
];
const FRAMES: FrameRecord[] = [
  {
    startMs: 990,
    durationMs: 330,
    scripts: [
      {
        source: 'https://shop.example/reviews.html',
        invoker: 'BUTTON#tab-reviews.onclick',
        durationMs: 300.4,
      },
      { source: 'https://shop.example/app.js', invoker: 'TimerHandler:setTimeout', durationMs: 12 },
    ],
  },
  // A frame long after the tap is not its cause.
  { startMs: 5000, durationMs: 80, scripts: [{ source: 'x.js', invoker: 'later', durationMs: 70 }] },
];

const interaction = (over: Partial<Interaction>): Interaction => ({
  name: 'click',
  selector: '#tab-reviews',
  durationMs: 320,
  inputDelayMs: 10,
  processingMs: 300,
  presentationMs: 10,
  ...over,
});

describe('interactionsOf', () => {
  it('keeps each interaction once, by its slowest event, slowest first, with the script behind it', () => {
    const interactions = interactionsOf({
      events: [...FAST_TAP, ...SLOW_TAP],
      frames: FRAMES,
      framesSupported: true,
    });
    expect(interactions).toEqual([
      {
        name: 'pointerup',
        selector: '#tab-reviews',
        durationMs: 312,
        inputDelayMs: 2,
        processingMs: 303,
        presentationMs: 7,
        script: {
          source: 'https://shop.example/reviews.html',
          invoker: 'BUTTON#tab-reviews.onclick',
          durationMs: 300,
        },
      },
      { name: 'click', durationMs: 24, inputDelayMs: 2, processingMs: 8, presentationMs: 14 },
    ]);
  });

  it('names no script when the frames it spans ran none for any time', () => {
    const [only] = interactionsOf({
      events: SLOW_TAP,
      frames: [
        { startMs: 1080, durationMs: 300, scripts: [{ source: 'a.js', invoker: 'x', durationMs: 0 }] },
      ],
      framesSupported: true,
    });
    expect(only?.script).toBeUndefined();
  });

  it('borrows the element from another event of the same interaction on a tie', () => {
    const [only] = interactionsOf({
      events: [event({ selector: '#menu' }), event({ name: 'pointerup' })],
      frames: [],
      framesSupported: false,
    });
    expect(only?.selector).toBe('#menu');
  });
});

describe('dominantPhase and isSlow', () => {
  it('names the phase that takes longest', () => {
    expect(dominantPhase(interaction({}))).toBe('processingMs');
    expect(dominantPhase(interaction({ inputDelayMs: 400 }))).toBe('inputDelayMs');
    expect(dominantPhase(interaction({ presentationMs: 400 }))).toBe('presentationMs');
  });

  it('judges by the INP threshold: slow above 200 ms', () => {
    expect(isSlow(interaction({ durationMs: 200 }))).toBe(false);
    expect(isSlow(interaction({ durationMs: 208 }))).toBe(true);
  });
});

describe('analyzeInteractions', () => {
  const slow = interaction({
    script: { source: 'https://shop.example/reviews.html', invoker: 'onclick', durationMs: 300 },
  });

  it('reports the slowest interaction with its phases and script, confirmed when it is slow again', () => {
    const { report, findings } = analyzeInteractions(
      {
        actions: 3,
        interactions: [slow, interaction({ durationMs: 30 })],
        again: interaction({ durationMs: 312 }),
      },
      SOURCE,
    );
    expect(report).toMatchObject({ status: 'review', confidence: 'confirmed' });
    expect(report.measurements?.[0]).toMatchObject({ name: 'INP', value: 320 });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      confidence: 'confirmed',
      title: 'The page is slow to answer a tap on #tab-reviews on the galaxy-s25',
    });
    expect(findings[0]?.description).toContain('Most of the wait is the processing.');
    expect(findings[0]?.description).toContain('Tapped again, it took 312 ms.');
    expect(findings[0]?.recommendation).toContain('yield');
    expect(findings[0]?.evidence).toEqual([
      { kind: 'selector', selector: '#tab-reviews' },
      { kind: 'note', text: 'click: input delay 10 ms, processing 300 ms, presentation delay 10 ms' },
      { kind: 'note', text: 'Longest script: onclick in https://shop.example/reviews.html (300 ms)' },
    ]);
  });

  it('keeps the finding possible when the second tap is fast', () => {
    const { report, findings } = analyzeInteractions(
      { actions: 1, interactions: [slow], again: interaction({ durationMs: 40 }) },
      SOURCE,
    );
    expect(report.confidence).toBe('possible');
    expect(findings[0]?.confidence).toBe('possible');
    expect(findings[0]?.description).toContain('Tapped again, it took 40 ms, within the limit.');
  });

  it('fails above 500 ms, and passes a page whose slowest tap is quick', () => {
    expect(
      analyzeInteractions({ actions: 1, interactions: [interaction({ durationMs: 640 })] }, SOURCE).report
        .status,
    ).toBe('failed');
    const quick = analyzeInteractions(
      { actions: 2, interactions: [interaction({ durationMs: 48 })] },
      SOURCE,
    );
    expect(quick.report.status).toBe('passed');
    expect(quick.findings).toEqual([]);
  });

  it('is not applicable without a control to use, and passes when every interaction was under what Event Timing records', () => {
    expect(analyzeInteractions({ actions: 0, interactions: [] }, SOURCE).report.status).toBe(
      'not-applicable',
    );
    // On a fast machine a quick page leaves no entry at all: that is the best case, not a lack of evidence.
    const quick = analyzeInteractions({ actions: 2, interactions: [] }, SOURCE);
    expect(quick.findings).toEqual([]);
    expect(quick.report).toMatchObject({
      status: 'passed',
      reason:
        "each of the 2 safe interactions answered in under 16 ms, the least the browser's Event Timing records",
    });
    expect(quick.report.measurements).toContainEqual(
      expect.objectContaining({ name: 'interactions', value: 0 }),
    );
  });
});

const MB = 1024 * 1024;
const steps = (nodes: number[], heapMb: number[], added = 100): ScrollStep[] =>
  nodes.map((domNodes, i) => ({
    domNodes,
    heapBytes: (heapMb[i] ?? 0) * MB,
    added: i === 0 ? 0 : added * i,
  }));

describe('analyzeScroll', () => {
  it('reports a feed that keeps every item and memory that grows at every step', () => {
    const { report, findings } = analyzeScroll(
      steps([2466, 3666, 4866, 6066, 7266, 8466], [4.7, 6.7, 8.7, 10.7, 12.8, 14.8]),
      SOURCE,
    );
    expect(report.status).toBe('review');
    expect(findings.map((f) => f.title)).toEqual([
      'The feed keeps every item it has shown as it scrolls',
      'Memory grows at every scroll and is never released',
    ]);
    expect(findings[0]?.evidence).toEqual([
      { kind: 'note', text: 'DOM nodes per step: 2466 → 3666 → 4866 → 6066 → 7266 → 8466' },
    ]);
  });

  it('passes a feed that keeps a window of its items', () => {
    const { report, findings } = analyzeScroll(steps([366, 366, 366, 366], [3, 3.1, 3, 3.1]), SOURCE);
    expect(report.status).toBe('passed');
    expect(findings).toEqual([]);
  });

  it('needs the DOM over its limit and still growing, and the heap to grow at every step', () => {
    const bigButSteady = analyzeScroll(
      steps([MAX_SCROLLED_NODES + 500, MAX_SCROLLED_NODES + 500], [3, 3]),
      SOURCE,
    );
    expect(bigButSteady.findings).toEqual([]);
    // Over the limit in all, but one step released memory: a collection, not a leak.
    const overInAll = MAX_HEAP_GROWTH_BYTES / MB + 4;
    const released = analyzeScroll(steps([300, 300, 300], [2, 1, overInAll]), SOURCE);
    expect(released.findings).toEqual([]);
  });

  it('is not applicable when scrolling added nothing, and inconclusive without two steps', () => {
    expect(analyzeScroll(steps([300, 300], [2, 2], 0), SOURCE).report).toMatchObject({
      status: 'not-applicable',
      reason: 'the page added nothing as it scrolled',
    });
    expect(analyzeScroll(steps([300], [2]), SOURCE).report.status).toBe('inconclusive');
  });
});
