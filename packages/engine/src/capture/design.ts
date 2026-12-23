/**
 * Reads what a page's design is judged by (ADR-0043): what its elements say
 * (in-page-design.ts) and how busy its first screen looks (pixels.ts). It
 * reads the page unscrolled and never acts on it.
 */
import type { Page } from 'playwright';
import { screenPixels } from '../browser/screenshot.ts';
import type { DesignFacts } from '../schemas/capture.ts';
import { DESIGN_HELPERS, DESIGN_LIMITS, readDesign } from './in-page-design.ts';
import { runProbeWith } from './in-page-layout.ts';
import { contoursOf, decodePng } from './pixels.ts';

export async function measureDesign(page: Page): Promise<DesignFacts> {
  const elements = await runProbeWith(page, DESIGN_HELPERS, readDesign, DESIGN_LIMITS);
  const pixels = decodePng(await screenPixels(page));
  return { ...elements, contours: pixels ? contoursOf(pixels) : null };
}
