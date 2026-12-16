/**
 * The analyzers of the visual agent (docs/CHECKS.md, Visual;
 * visual-defect-detection). Each reads one device's capture, never a live
 * page, and judges one check on that device: the agent runs them on every
 * device and joins what each finds. A capture that met an obstacle makes the
 * check inconclusive, never a finding.
 *
 * A defect is titled by the element it is in, never by a measured value, so
 * the same defect on two devices, or on a second load, is one finding.
 */
import {
  amountOf,
  CURRENCY,
  FLOAT_TAIL,
  isErrorText,
  textDefectOf,
  UNRENDERED,
  type TextDefectKind,
} from '../capture/visible-text.ts';
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Evidence, PageType } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, obstructed, type Problem } from './conclude.ts';

const checks = {
  images: requireCheck('visual.images-load'),
  text: requireCheck('visual.text-renders'),
  errors: requireCheck('visual.no-error-messages'),
  clipped: requireCheck('visual.text-not-clipped'),
  covered: requireCheck('visual.controls-uncovered'),
  lazy: requireCheck('visual.lazy-media-loads'),
  prices: requireCheck('visual.prices-render'),
  format: requireCheck('visual.price-format'),
};

/** An image this small on both sides is a tracking pixel, not content. */
export const TRACKING_PX = 2;
/** A background or poster at least this large on both sides is content, such as a hero; smaller is decoration. */
export const CONTENT_MEDIA_PX = 100;
/** A block with more characters than this is prose: words in it that look like a bug or an error are about one. */
export const LONG_BLOCK_CHARS = 200;

type Visual = NonNullable<CaptureData['visual']>;
type Image = CaptureData['layout']['images'][number];

const selector = (css: string, snippet?: string): Evidence => ({
  kind: 'selector',
  selector: css,
  ...(snippet ? { snippet } : {}),
});

/** A visible text quoted as far as the evidence needs it. */
const quote = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);

/** The capture's visual facts, or why the check cannot be judged without them. */
function visualOf(capture: CaptureData): Visual | string {
  return capture.visual ?? `capture ${capture.id} could not read what the page shows`;
}

type Request = CaptureData['requests'][number];

/** The image's request in the capture's log. */
function requestOf(capture: CaptureData, url: string): Request | undefined {
  return capture.requests.find((r) => r.url === url);
}

/** Why a broken image did not show, from its request: it failed, answered an error, or did not decode. */
function failureOf(request: Request | undefined): string {
  if (request?.failure) return `failed (${request.failure})`;
  const status = request?.status;
  return status !== undefined && status >= 400
    ? `answered HTTP ${String(status)}`
    : 'loaded, but the browser could not decode it';
}

function requestEvidence(request: Request | undefined): Evidence[] {
  if (!request) return [];
  const { method, url, resourceType, status } = request;
  return [{ kind: 'request', method, url, resourceType, ...(status === undefined ? {} : { status }) }];
}

/** A broken image: finished without a natural size, shown, larger than a pixel and not waiting for a script. */
export function isBroken(image: Image): boolean {
  if (!image.complete || image.naturalWidth > 0 || !image.src) return false;
  if (image.hidden || image.offscreen || image.pending) return false;
  return image.width > TRACKING_PX || image.height > TRACKING_PX;
}

function brokenImage(capture: CaptureData, image: Image): Problem | undefined {
  const request = requestOf(capture, image.src);
  // The egress proxy refused it: the tool's doing, not the page's.
  if (request?.refusal !== undefined) return undefined;
  const where = image.selector ?? 'an image';
  const reason = failureOf(request);
  return {
    title: `The image ${where} does not load`,
    description: `It asks for ${image.src}, which ${reason}, so the page shows a broken image in its place.`,
    recommendation: reason.startsWith('loaded')
      ? 'Re-export the file in a format browsers decode, such as WebP, AVIF, JPEG or PNG.'
      : 'Fix the image URL, or publish the file it points to.',
    evidence: [selector(where, image.src), ...requestEvidence(request)],
    ...(image.decorative ? { severity: 'minor' as const } : {}),
  };
}

const MEDIA_LABEL: Readonly<Record<Visual['media'][number]['kind'], string>> = {
  background: 'background image',
  poster: 'video poster',
  icon: 'icon',
  sprite: 'icon sprite',
};

function brokenMedia(item: Visual['media'][number]): Problem {
  const label = MEDIA_LABEL[item.kind];
  const content = item.width >= CONTENT_MEDIA_PX && item.height >= CONTENT_MEDIA_PX;
  const missingSymbol = item.kind === 'icon';
  return {
    title: `The ${label} of ${item.selector} does not load`,
    description: missingSymbol
      ? `It points to the symbol ${item.url}, which no element in the page defines, so the icon shows empty.`
      : `It asks for ${item.url}, which ${item.failed.startsWith('HTTP') ? `answered ${item.failed}` : `failed (${item.failed})`}.`,
    recommendation: missingSymbol
      ? "Add the symbol to the page's SVG sprite, or point the icon to one that exists."
      : 'Fix the URL in the stylesheet or the markup, or publish the file it points to.',
    evidence: [selector(item.selector, item.url)],
    ...(content && !missingSymbol && item.kind !== 'sprite' ? {} : { severity: 'minor' as const }),
  };
}

/** Every image, background, poster and icon the page shows loads (visual-defect-detection, Broken media). */
export function analyzeImages(capture: CaptureData): Analysis {
  const check = checks.images;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const images = capture.layout.images.filter(isBroken).flatMap((i) => brokenImage(capture, i) ?? []);
  const shown = capture.layout.images.filter((i) => !i.hidden && !i.offscreen).length;
  const visual = capture.visual;
  const media = (visual?.media ?? []).map(brokenMedia);
  const icons = (visual?.media ?? []).filter((m) => m.kind === 'icon' || m.kind === 'sprite').length;
  return conclude(check, capture, {
    problems: [...images, ...media],
    measurements: [
      { name: 'broken images', value: images.length + media.length - icons, unit: 'count' },
      { name: 'broken icons', value: icons, unit: 'count' },
      { name: 'media shown', value: shown + (visual?.mediaTotal ?? 0), unit: 'count' },
    ],
  });
}

const TEXT_DEFECTS: Readonly<Record<TextDefectKind, { shows: string; why: string; fix: string }>> = {
  unresolved: {
    shows: 'a value the code never rendered',
    why: 'A missing or non-numeric value reached the page as undefined, null, NaN or [object Object].',
    fix: 'Find where the page builds this text, and handle the missing value before it renders.',
  },
  template: {
    shows: 'template syntax',
    why: 'The template was not filled in with its data, so its placeholder shows.',
    fix: 'Render the template with its data before the page shows it.',
  },
  key: {
    shows: 'a message key',
    why: "A translation key shows in place of its text: the message is missing from the page language's file.",
    fix: "Add the key to the translation for the page's language, or fix its name.",
  },
  mojibake: {
    shows: 'garbled characters',
    why: 'UTF-8 text was read as Windows-1252 or Latin-1, so each accented letter shows as two symbols.',
    fix: 'Serve the page and its data as UTF-8: charset=utf-8 in Content-Type, and <meta charset="utf-8">.',
  },
  replacement: {
    shows: 'replacement characters',
    why: 'Text in another encoding was read as UTF-8, and the browser could not decode it.',
    fix: 'Convert the text to UTF-8 where it is stored, or declare the encoding it is in.',
  },
  placeholder: {
    shows: 'placeholder text',
    why: 'Placeholder text such as Lorem ipsum or TODO reached the published page.',
    fix: 'Replace it with the real content, or hide the element until the content exists.',
  },
};

/** Prose can mention these without being broken: in a long paragraph they are content. */
const PROSE_KINDS: ReadonlySet<TextDefectKind> = new Set(['unresolved', 'template', 'key']);
/** On a documentation page, code-like text is the subject: only encoding errors and placeholders count. */
const DOCS_KINDS: ReadonlySet<TextDefectKind> = new Set(['mojibake', 'replacement', 'placeholder']);

/** The rendering bug a captured text shows on this page type, if it counts. */
export function textDefect(
  text: Visual['texts'][number],
  pageType: PageType | undefined,
): TextDefectKind | undefined {
  const kind = textDefectOf(text.text);
  if (!kind) return undefined;
  if (PROSE_KINDS.has(kind) && text.blockChars > LONG_BLOCK_CHARS) return undefined;
  return pageType === 'docs' && !DOCS_KINDS.has(kind) ? undefined : kind;
}

/** Visible text shows its values and characters (visual-defect-detection, Rendering bugs). */
export function analyzeTextRenders(capture: CaptureData, pageType?: PageType): Analysis {
  const check = checks.text;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const visual = visualOf(capture);
  if (typeof visual === 'string') return inconclusive(check, capture, visual);
  const problems = visual.texts.flatMap((text): Problem[] => {
    const kind = textDefect(text, pageType);
    if (!kind) return [];
    const { shows, why, fix } = TEXT_DEFECTS[kind];
    return [
      {
        title: `${text.selector} shows ${shows}`,
        description: `It reads "${quote(text.text)}". ${why}`,
        recommendation: fix,
        evidence: [selector(text.selector, quote(text.text))],
      },
    ];
  });
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'rendering bugs', value: problems.length, unit: 'count' }],
  });
}

const CONTEXT_LABEL: Readonly<Record<Visual['texts'][number]['context'], string>> = {
  alert: 'in an alert',
  title: 'as the main heading',
  heading: 'as a heading',
  main: 'in the main content',
  other: 'on the page',
};

/** An error message where a visitor reads it as one: an alert, a heading or a short block. */
export function isErrorMessage(text: Visual['texts'][number]): boolean {
  if (!isErrorText(text.text)) return false;
  const strong = text.context === 'alert' || text.context === 'title' || text.context === 'heading';
  return strong || text.blockChars <= LONG_BLOCK_CHARS;
}

/** The page shows no error message (visual-defect-detection, Visible error text). */
export function analyzeErrorMessages(capture: CaptureData, pageType?: PageType): Analysis {
  const check = checks.errors;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (pageType === 'error') return notApplicable(check, capture, "an error page's message is its content");
  const visual = visualOf(capture);
  if (typeof visual === 'string') return inconclusive(check, capture, visual);
  const replaced = visual.mainText !== undefined && isErrorText(visual.mainText);
  const problems: Problem[] = visual.texts.filter(isErrorMessage).map((text) => ({
    title: `${text.selector} shows an error message`,
    description: `It reads "${quote(text.text)}" ${CONTEXT_LABEL[text.context]}: a part of the page failed to load or to work.${replaced ? ' The main content holds nothing else.' : ''}`,
    recommendation:
      "Find what failed behind the message: the same page's network and console results name the likely cause.",
    evidence: [selector(text.selector, quote(text.text))],
    ...(replaced || text.context === 'title' ? { severity: 'critical' as const } : {}),
  }));
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'visible error texts', value: problems.length, unit: 'count' }],
  });
}

/** No container cuts its text without an ellipsis or a way to show the rest (css-rendering-failures). */
export function analyzeClipped(capture: CaptureData): Analysis {
  const check = checks.clipped;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const visual = visualOf(capture);
  if (typeof visual === 'string') return inconclusive(check, capture, visual);
  const problems: Problem[] = visual.clipped.map((clip) => ({
    title: `${clip.selector} cuts its text`,
    description: `"${quote(clip.text)}" is cut by ${String(clip.cutPx)} px at its ${clip.axis === 'x' ? 'side' : 'bottom'}: the container hides what overflows it, with no ellipsis and no control to show the rest.`,
    recommendation:
      clip.axis === 'x'
        ? 'Let the text wrap, or end it with text-overflow: ellipsis and give the full text another way to show.'
        : 'Let the container grow with its text, or clamp it with line-clamp and a control that shows the rest.',
    evidence: [selector(clip.selector, quote(clip.text))],
  }));
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'clipped elements', value: problems.length, unit: 'count' }],
  });
}

/** No unrelated element covers the center of a control (visual-defect-detection, Layout). */
export function analyzeCovered(capture: CaptureData): Analysis {
  const check = checks.covered;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const visual = visualOf(capture);
  if (typeof visual === 'string') return inconclusive(check, capture, visual);
  const byCover = Map.groupBy(visual.covered, (c) => c.by);
  const problems: Problem[] = [...byCover].map(([by, controls]) => {
    const [first] = controls;
    const names = controls.map((c) => (c.name ? `${c.selector} ("${quote(c.name)}")` : c.selector));
    return {
      title: `${by} covers ${first?.selector ?? 'a control'}`,
      description: `A click at the center of ${names.join(', ')} lands on ${by}, an element on top that is not a dialog, a menu or a fixed header.`,
      recommendation:
        'Move the covering element, give it pointer-events: none if it is decoration, or raise the control above it with z-index.',
      evidence: controls.map((c) => selector(c.selector, `covered by ${by}`)),
    };
  });
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'covered controls', value: visual.covered.length, unit: 'count' },
      { name: 'controls tested', value: visual.coveredTested, unit: 'count' },
    ],
  });
}

/** A lazy image that has not loaded: a script's still showing its placeholder, a native one never finished. */
export function isStuck(image: Image): boolean {
  return image.lazy === 'script' ? image.pending === true : image.lazy === 'native' && !image.complete;
}

/** Images that load late have loaded once the page is scrolled through (visual-defect-detection, Broken media). */
export function analyzeLazyMedia(capture: CaptureData): Analysis {
  const check = checks.lazy;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (capture.marks?.scroll === undefined) {
    return inconclusive(
      check,
      capture,
      'the readiness ladder did not scroll the page, so lazy images had no cue to load',
    );
  }
  const lazy = capture.layout.images.filter((i) => i.lazy && !i.hidden && !i.offscreen);
  if (lazy.length === 0) return notApplicable(check, capture, 'the page shows no image that loads late');
  const problems: Problem[] = lazy.filter(isStuck).map((image) => {
    const where = image.selector ?? 'an image';
    const native = image.lazy === 'native';
    return {
      title: `The lazy image ${where} never loads`,
      description: native
        ? 'It waits for the scroll (loading="lazy"), and had not loaded after the page was scrolled through to the end.'
        : 'A script should swap in its image when it comes into view, and it still shows its placeholder after the page was scrolled through to the end.',
      recommendation: native
        ? 'Check that the image can reach the viewport, or drop loading="lazy" for it.'
        : 'Fix the lazy loader so it swaps in the data-src of every image that comes into view, or use loading="lazy" instead.',
      evidence: [selector(where, image.src)],
    };
  });
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'lazy images not loaded', value: problems.length, unit: 'count' },
      { name: 'lazy images', value: lazy.length, unit: 'count' },
    ],
  });
}

type Price = Visual['prices'][number];

/** The capture's prices, or why the price checks do not apply. */
function pricesOf(capture: CaptureData): Price[] | string {
  const visual = visualOf(capture);
  if (typeof visual === 'string') return visual;
  return visual.prices.length > 0 ? visual.prices : '';
}

/** What is wrong with one price's text, if anything: an unrendered value, no amount, or a floating-point tail. */
function priceDefect(price: Price): { what: string; fix: string } | undefined {
  if (UNRENDERED.test(price.text)) {
    return {
      what: 'shows a value the code never rendered',
      fix: 'Handle a missing or non-numeric price where the page formats it, and show the product as unavailable instead.',
    };
  }
  if (!/\d/.test(price.text)) {
    return {
      what: 'shows a currency with no amount',
      fix: 'Render the amount, or replace the price with a message such as "price on request".',
    };
  }
  if (price.tail || FLOAT_TAIL.test(price.text)) {
    return {
      what: 'shows a floating-point tail',
      fix: "Format the amount with the currency's decimals, such as Intl.NumberFormat with style: 'currency'.",
    };
  }
  return undefined;
}

/** A sale's old and new price, when the old one is not the higher. */
function invertedPair(group: readonly Price[]): [Price, Price] | undefined {
  const old = group.find((p) => p.old);
  const current = group.find((p) => !p.old);
  if (group.length !== 2 || !old || !current) return undefined;
  const [before, now] = [amountOf(old.text), amountOf(current.text)];
  return before !== undefined && now !== undefined && before <= now ? [old, current] : undefined;
}

/** A sale whose struck-through price is not the higher of the two: each pair once. */
function invertedSales(prices: readonly Price[]): Problem[] {
  const groups = Map.groupBy(
    prices.filter((p) => p.group !== undefined),
    (p) => p.group,
  );
  return [...groups.values()].flatMap((group): Problem[] => {
    const pair = invertedPair(group);
    if (!pair) return [];
    const [old, current] = pair;
    return [
      {
        title: `The old price ${old.selector} is not higher than the price beside it`,
        description: `It shows ${old.text} struck through beside ${current.text}: a discount that raises the price misleads the visitor.`,
        recommendation:
          'Check which of the two is the sale price, and strike through only the higher, original one.',
        evidence: [selector(old.selector, old.text), selector(current.selector, current.text)],
      },
    ];
  });
}

/** Every price shows an amount, and a sale's old price is the higher (visual-defect-detection, Rendering bugs). */
export function analyzePrices(capture: CaptureData): Analysis {
  const check = checks.prices;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const prices = pricesOf(capture);
  if (prices === '')
    return notApplicable(check, capture, 'the page shows no element its markup names as a price');
  if (typeof prices === 'string') return inconclusive(check, capture, prices);
  const broken = prices.flatMap((price): Problem[] => {
    const defect = priceDefect(price);
    if (!defect) return [];
    return [
      {
        title: `The price ${price.selector} ${defect.what}`,
        description: `It reads "${quote(price.text)}".`,
        recommendation: defect.fix,
        evidence: [selector(price.selector, quote(price.text))],
      },
    ];
  });
  const problems = [...broken, ...invertedSales(prices)];
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'broken prices', value: problems.length, unit: 'count' },
      { name: 'prices', value: prices.length, unit: 'count' },
    ],
  });
}

/** The decimal separator the language writes, from Unicode CLDR through Intl; undefined for an unknown tag. */
export function decimalSeparator(lang: string): string | undefined {
  try {
    return new Intl.NumberFormat(lang).formatToParts(1.5).find((p) => p.type === 'decimal')?.value;
  } catch {
    return undefined;
  }
}

/** The amount's last separator and the digits after it: the decimals, unless three follow. */
function lastSeparator(text: string): { used: string | undefined; digits: string } {
  const match = /\d([.,])(\d+)$/.exec(text.replace(/[^\d.,]+$/, ''));
  return { used: match?.[1], digits: match?.[2] ?? '' };
}

/** How a price is written against the page's language, if it is off. */
function formatIssue(price: Price, decimal: string | undefined): { what: string; fix: string } | undefined {
  if (!CURRENCY.test(price.text)) {
    return {
      what: 'has no currency',
      fix: "Show the currency with the amount, as Intl.NumberFormat with style: 'currency' writes it.",
    };
  }
  const { used, digits } = lastSeparator(price.text);
  if (digits.length === 1) {
    return { what: 'shows one decimal', fix: 'Show the amount with two decimals, such as 10,50.' };
  }
  if (decimal && used && digits.length === 2 && used !== decimal) {
    const name = (c: string) => (c === ',' ? 'comma' : 'dot');
    return {
      what: `uses a ${name(used)} for decimals`,
      fix: `Write the amount with a ${name(decimal)} for decimals, as the page's language does.`,
    };
  }
  return undefined;
}

/** Prices are written as the page's language writes money (Unicode UTS #35, Numbers): a heuristic. */
export function analyzePriceFormat(capture: CaptureData): Analysis {
  const check = checks.format;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const prices = pricesOf(capture);
  if (prices === '')
    return notApplicable(check, capture, 'the page shows no element its markup names as a price');
  if (typeof prices === 'string') return inconclusive(check, capture, prices);
  const decimal = decimalSeparator(capture.visual?.lang ?? '');
  // A discount badge or a price that did not render is judged elsewhere.
  const judged = prices.filter((p) => !p.text.includes('%') && priceDefect(p) === undefined);
  const problems = judged.flatMap((price): Problem[] => {
    const issue = formatIssue(price, decimal);
    if (!issue) return [];
    return [
      {
        title: `The price ${price.selector} ${issue.what}`,
        description: `It reads "${quote(price.text)}"${capture.visual?.lang ? ` on a page in ${capture.visual.lang}` : ''}.`,
        recommendation: issue.fix,
        evidence: [selector(price.selector, quote(price.text))],
      },
    ];
  });
  return conclude(check, capture, { problems });
}

/** The checks of `visual.core`, by ID, with the page type the text checks need. */
export function coreAnalyzers(pageType?: PageType): Record<string, (capture: CaptureData) => Analysis> {
  return {
    [checks.images.id]: analyzeImages,
    [checks.text.id]: (capture) => analyzeTextRenders(capture, pageType),
    [checks.errors.id]: (capture) => analyzeErrorMessages(capture, pageType),
    [checks.clipped.id]: analyzeClipped,
    [checks.covered.id]: analyzeCovered,
  };
}
