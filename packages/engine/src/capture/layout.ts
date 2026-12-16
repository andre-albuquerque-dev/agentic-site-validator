/**
 * Reads a page's layout as a capture keeps it (schemas/capture.ts): the same
 * reading serves a capture and a live session that measures again, such as
 * the responsive agent's width scan, so both judge the same facts.
 */
import type { Page } from 'playwright';
import { CAPTURE_LIMITS, type Capture } from '../schemas/capture.ts';
import { readLayout, readOverflow, readStickyCoverage, readTextSizes, runProbe } from './in-page-layout.ts';

/** Text below this size is hard to read on a phone (responsive-audit, Legibility). */
export const SMALL_TEXT_PX = 12;
/** Text nodes read per page: enough for long articles, bounded for huge ones. */
const MAX_TEXT_NODES = 20_000;
/** The grid of hit tests that measures sticky coverage, in CSS pixels: fine enough for a bar one line tall. */
const COVERAGE_CELL_PX = 10;
/** Time for scroll handlers to show or hide what they manage, such as a header that hides on scroll. */
const SCROLL_SETTLE_MS = 150;

export interface LayoutReading {
  layout: Capture['layout'];
  /** The caps the reading reached, such as `images`. */
  capsReached: string[];
}

/**
 * The page's layout facts. With `sweep`, for touch devices, it also scrolls
 * through the page to measure what fixed and sticky elements cover, and
 * returns to the top: read it after anything that needs the page unscrolled.
 */
export async function measureLayout(page: Page, { sweep }: { sweep: boolean }): Promise<LayoutReading> {
  const caps: string[] = [];
  const limits = {
    images: CAPTURE_LIMITS.images,
    interactive: CAPTURE_LIMITS.interactive,
    navigation: CAPTURE_LIMITS.navigation,
    text: CAPTURE_LIMITS.text,
  };
  const { imagesTotal, interactiveTotal, navigationTotal, ...facts } = await runProbe(
    page,
    readLayout,
    limits,
  );
  if (imagesTotal > limits.images) caps.push('images');
  if (interactiveTotal > limits.interactive) caps.push('interactive');
  if (navigationTotal > limits.navigation) caps.push('navigation');
  const overflow = await runProbe(page, readOverflow, CAPTURE_LIMITS.overflow);
  if (overflow.total > CAPTURE_LIMITS.overflow) caps.push('overflow');
  const textSizes = await runProbe(page, readTextSizes, {
    smallPx: SMALL_TEXT_PX,
    samples: CAPTURE_LIMITS.textSamples,
    maxNodes: MAX_TEXT_NODES,
  });
  const sticky = sweep
    ? await runProbe(page, readStickyCoverage, {
        cell: COVERAGE_CELL_PX,
        settleMs: SCROLL_SETTLE_MS,
        maxElements: CAPTURE_LIMITS.stickyElements,
      })
    : undefined;
  return {
    layout: { ...facts, overflow: overflow.causes, textSizes, ...(sticky ? { sticky } : {}) },
    capsReached: caps,
  };
}
