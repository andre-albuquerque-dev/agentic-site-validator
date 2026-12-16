/**
 * Reads what a page shows as a capture keeps it (schemas/capture.ts,
 * `visual`), for the visual agent: the same reading serves a capture and a
 * live session that checks a device again, so both judge the same facts.
 */
import type { Page } from 'playwright';
import { CAPTURE_LIMITS, type Capture, type CapturedRequest } from '../schemas/capture.ts';
import { runProbeWith } from './in-page-layout.ts';
import {
  type ClipArgs,
  type CoverArgs,
  type PriceArgs,
  type TextArgs,
  readClipped,
  readCovered,
  readMedia,
  readPrices,
  readTexts,
  VISUAL_HELPERS,
} from './in-page-visual.ts';
import { HOST_OR_FILE, TEXT_FILTER } from './visible-text.ts';

/** Elements whose backgrounds are read: enough for long pages, bounded for huge ones. */
const MAX_ELEMENTS = 5_000;
/** Text nodes read per page, as for text sizes. */
const MAX_TEXT_NODES = 20_000;
/** The main content's text is kept when it is this short: an error may have replaced the page. */
const MAIN_TEXT_MAX = 300;
/** A cut this small is rounding, or a descender that touches the edge. */
const CLIP_TOLERANCE_PX = 2;
/** Screens scrolled to test controls for cover, and the pause on each for scroll handlers. */
const COVER_SCREENS = 8;
const COVER_SETTLE_MS = 50;
/** Controls tested for cover, as for touch targets. */
const MAX_TARGETS = CAPTURE_LIMITS.interactive;
/** Elements named as prices that are read. */
const MAX_PRICE_ELEMENTS = 300;
const NAME_MAX = 100;

/** What the markup names as a price: schema.org's `price`, or a class or data attribute with the word in English, Portuguese or Spanish. */
export const PRICE_SELECTOR =
  '[itemprop="price"], [class*="price" i], [class*="preco" i], [class*="preço" i], [class*="precio" i], [data-price]';
/** What a price shows: a digit, a currency, or a value that failed to render. */
export const PRICE_VALUE =
  /\d|NaN|undefined|\bnull\b|\[object|[$€£¥₹]|R\$|\b(?:BRL|USD|EUR|GBP|MXN|ARS|CLP|COP)\b/;

/** One amount: digits with their thousands and decimal separators, a no-break space among them. */
export const PRICE_AMOUNT = /\d(?:[\d.,\u00A0\u202F]*\d)?/;
/** A container of more prices than this is a list of products, not one product's old and new prices. */
const PRICE_GROUP_MAX = 3;

const TEXT_ARGS: TextArgs = {
  ...TEXT_FILTER,
  exclude: HOST_OR_FILE.source,
  max: CAPTURE_LIMITS.visibleTexts,
  maxNodes: MAX_TEXT_NODES,
  mainMax: MAIN_TEXT_MAX,
};
const CLIP_ARGS: ClipArgs = {
  max: CAPTURE_LIMITS.clipped,
  maxNodes: MAX_TEXT_NODES,
  tolerancePx: CLIP_TOLERANCE_PX,
};
const PRICE_ARGS: PriceArgs = {
  selector: PRICE_SELECTOR,
  value: PRICE_VALUE.source,
  amount: PRICE_AMOUNT.source,
  groupMax: PRICE_GROUP_MAX,
  max: CAPTURE_LIMITS.prices,
  maxElements: MAX_PRICE_ELEMENTS,
  textMax: CAPTURE_LIMITS.text,
};
const COVER_ARGS: CoverArgs = {
  maxScreens: COVER_SCREENS,
  settleMs: COVER_SETTLE_MS,
  max: CAPTURE_LIMITS.covered,
  maxTargets: MAX_TARGETS,
  textMax: NAME_MAX,
};

export interface VisualReading {
  visual: NonNullable<Capture['visual']>;
  /** The caps the reading reached, such as `visible-texts`. */
  capsReached: string[];
}

/**
 * Why each request the page made did not load, by URL: what the browser
 * said, or the HTTP status. A request the egress proxy refused is the
 * tool's doing, not the page's, and is left out.
 */
export function failuresOf(requests: readonly CapturedRequest[]): Map<string, string> {
  const failures = new Map<string, string>();
  for (const { url, failure, status, refusal } of requests) {
    if (refusal !== undefined) continue;
    if (failure !== undefined) failures.set(url, failure);
    else if (status !== undefined && status >= 400) failures.set(url, `HTTP ${String(status)}`);
  }
  return failures;
}

/**
 * The page's visual facts. It scrolls through the page to test controls for
 * cover and returns to the top: read it after anything that needs the page
 * unscrolled, and before the screenshot.
 */
export async function measureVisual(
  page: Page,
  failures: ReadonlyMap<string, string>,
): Promise<VisualReading> {
  const run = <A, R>(fn: (arg: A, h: typeof VISUAL_HELPERS) => R | Promise<R>, arg: A) =>
    runProbeWith(page, VISUAL_HELPERS, fn, arg);
  const media = await run(readMedia, {
    failed: Object.fromEntries(failures),
    maxElements: MAX_ELEMENTS,
    max: CAPTURE_LIMITS.media,
  });
  const texts = await run(readTexts, TEXT_ARGS);
  const clipped = await run(readClipped, CLIP_ARGS);
  const prices = await run(readPrices, PRICE_ARGS);
  // Last: it scrolls, and returns to the top.
  const covered = await run(readCovered, COVER_ARGS);
  const caps = [
    media.failedTotal > CAPTURE_LIMITS.media ? 'media' : '',
    texts.total > CAPTURE_LIMITS.visibleTexts ? 'visible-texts' : '',
    clipped.total > CAPTURE_LIMITS.clipped ? 'clipped' : '',
    covered.total > CAPTURE_LIMITS.covered ? 'covered' : '',
    prices.total > CAPTURE_LIMITS.prices ? 'prices' : '',
  ].filter(Boolean);
  return {
    visual: {
      media: media.media,
      mediaTotal: media.total,
      texts: texts.texts,
      ...(texts.mainText === undefined ? {} : { mainText: texts.mainText }),
      clipped: clipped.clipped,
      covered: covered.covered,
      coveredTested: covered.tested,
      prices: prices.prices,
      ...(prices.lang === undefined ? {} : { lang: prices.lang }),
    },
    capsReached: caps,
  };
}
