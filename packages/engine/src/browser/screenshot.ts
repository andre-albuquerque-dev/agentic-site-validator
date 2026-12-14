/**
 * Screenshots (ADR-0013, section 4): every one masks form fields and editable
 * text, using the `mask` option of Playwright's screenshot API, and a full-page
 * capture stops at a height cap that protects the user's disk and memory.
 * Animations are stopped for the capture, finite ones at their end, so the
 * same page gives the same image on every device and every run.
 */
import type { Page } from 'playwright';

/** Fields that may hold what a visitor typed or a page prefilled. Buttons hold no personal data. */
export const MASKED_FIELDS =
  'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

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
  const mask = [page.locator(MASKED_FIELDS)];
  const animations = 'disabled';
  if (!options.fullPage) return { image: await page.screenshot({ mask, animations }), capped: false };
  const maxHeight = options.maxHeight ?? MAX_SCREENSHOT_HEIGHT;
  const { width, height } = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
  }));
  const clip = { x: 0, y: 0, width, height: Math.min(height, maxHeight) };
  return {
    image: await page.screenshot({ mask, animations, fullPage: true, clip }),
    capped: height > maxHeight,
  };
}
