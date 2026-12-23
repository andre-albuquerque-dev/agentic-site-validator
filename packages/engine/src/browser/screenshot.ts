/**
 * Screenshots (ADR-0013, section 4): every one masks form fields and editable
 * text, using the `mask` option of Playwright's screenshot API, and a full-page
 * capture stops at a height cap that protects the user's disk and memory.
 * Animations are stopped for the capture, finite ones at their end, so the
 * same page gives the same image on every device and every run.
 */
import type { Page } from 'playwright';
import { measure } from './natives.ts';

/** Fields that may hold what a visitor typed or a page prefilled. Buttons hold no personal data. */
export const MASKED_FIELDS =
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/** A neutral grey, so a covered field reads as an empty one and not as a color of the page. */
export const MASK_COLOR = '#c9ced6';

/** CSS pixels; past this a full-page capture is cut, and the cap is recorded. */
export const MAX_SCREENSHOT_HEIGHT = 8_000;

export interface ScreenshotOptions {
  fullPage?: boolean;
  maxHeight?: number;
}

export interface Screenshot {
  image: Buffer;
  /** The page was taller than the cap and the capture was cut. */
  capped: boolean;
}

export async function maskedScreenshot(page: Page, options: ScreenshotOptions = {}): Promise<Screenshot> {
  const covered = coveredBy(page);
  if (!options.fullPage) return { image: await page.screenshot(covered), capped: false };
  const maxHeight = options.maxHeight ?? MAX_SCREENSHOT_HEIGHT;
  const { width, height } = await measure(page, () => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
  }));
  const clip = { x: 0, y: 0, width, height: Math.min(height, maxHeight) };
  return {
    image: await page.screenshot({ ...covered, fullPage: true, clip }),
    capped: height > maxHeight,
  };
}

/** What the page shows without scrolling, for the designer's review: a WebP image, light enough to send (ADR-0043). */
export async function firstScreen(page: Page): Promise<Buffer> {
  return page.screenshot({ ...coveredBy(page), type: 'webp', quality: 70 });
}

/** The same first screen as a PNG with one pixel per CSS pixel, to measure it. */
export async function screenPixels(page: Page): Promise<Buffer> {
  return page.screenshot({ ...coveredBy(page), scale: 'css' });
}

const coveredBy = (page: Page) => ({
  mask: [page.locator(MASKED_FIELDS)],
  maskColor: MASK_COLOR,
  animations: 'disabled' as const,
});
