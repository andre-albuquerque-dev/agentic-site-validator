/**
 * What a capture reads about the layout inside the page (responsive-audit):
 * the boxes of images and interactive elements, the viewport meta tag, what
 * makes the page wider than the viewport, the sizes of its text, and what
 * fixed and sticky elements cover while the page scrolls. Images also say
 * whether they show, decorate or load lazily (visual-defect-detection).
 *
 * Probes run in the browser. Each receives the helpers below as an object, and
 * every helper is self-contained: it calls only the helpers passed to it. So
 * each part stays small, and `probe` joins their source into one expression
 * for `evaluate`.
 */
import type { Page } from 'playwright';
import { pristine, type Steps } from '../browser/natives.ts';
import type { OverflowKind } from '../schemas/capture.ts';

export interface Helpers {
  selectorOf(element: Element): string;
  isShown(element: Element): boolean;
  targetFlags(element: Element, h: Helpers): TargetFlags;
  contained(element: Element): boolean;
  causeOf(leaf: Element, h: Helpers): { element: Element; cause: OverflowKind };
  wideKind(element: Element, container: number): OverflowKind;
  textFacts(parent: Element, h: Helpers): { sizePx: number; shown: boolean };
  pinned(element: Element, cache: Map<Element, Element | null>): Element | null;
  coverage(cell: number, h: Helpers): { pct: number; elements: Element[] };
  offscreen(element: Element): boolean;
  isDecorative(element: Element): boolean;
  lazyOf(img: HTMLImageElement): ImageFacts['lazy'];
  imageFacts(img: HTMLImageElement, h: Helpers): ImageFacts;
  destinationOf(a: HTMLAnchorElement): string | undefined;
  navigationOf(textMax: number, h: Helpers): NavigationLink[];
}

/**
 * A short CSS selector: the nearest id, or up to four levels of tag and two
 * classes, with a position only where siblings share them.
 */
export function selectorOf(element: Element): string {
  const parts: string[] = [];
  for (let el: Element | null = element; el && parts.length < 4; el = el.parentElement) {
    const tag = el.tagName.toLowerCase();
    if (el.id || tag === 'body' || tag === 'html') {
      parts.unshift(el.id ? `#${CSS.escape(el.id)}` : tag);
      break;
    }
    const classes = [...el.classList]
      .slice(0, 2)
      .map((c) => `.${CSS.escape(c)}`)
      .join('');
    const parent = el.parentElement;
    const alike = parent ? parent.querySelectorAll(`:scope > ${tag}${classes}`).length : 1;
    const sameTag = parent ? [...parent.children].filter((s) => s.tagName === el.tagName) : [];
    const nth = alike > 1 ? `:nth-of-type(${String(sameTag.indexOf(el) + 1)})` : '';
    parts.unshift(`${tag}${classes}${nth}`);
  }
  return parts.join(' > ');
}

/** Rendered and visible: not hidden by `display`, `visibility` or `opacity`, and not of zero size. */
export function isShown(element: Element): boolean {
  const box = Element.prototype.getBoundingClientRect.call(element);
  if (box.width === 0 || box.height === 0) return false;
  return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

export interface TargetFlags {
  hidden?: true;
  /** A link inside a sentence: exempt from WCAG 2.2 SC 2.5.8. */
  inline?: true;
  /** A form control the browser draws, as the author left it: exempt too. */
  native?: true;
}

/** How WCAG 2.2 SC 2.5.8 (Target Size, Minimum) treats an interactive element. */
export function targetFlags(element: Element, h: Helpers): TargetFlags {
  const flags: TargetFlags = {};
  if (!h.isShown(element)) flags.hidden = true;
  const style = getComputedStyle(element);
  if (element.tagName === 'A' && style.display === 'inline') {
    const own = element.textContent.trim().length;
    const around = (element.parentElement?.textContent ?? '').trim().length;
    if (around > own) flags.inline = true;
  }
  if (/^(INPUT|SELECT)$/.test(element.tagName) && style.appearance !== 'none') flags.native = true;
  return flags;
}

/**
 * Outside what the page shows: beyond the viewport's sides, or wholly outside
 * an ancestor that clips its content, as the hidden slides of a carousel are.
 */
export function offscreen(element: Element): boolean {
  const box = Element.prototype.getBoundingClientRect.call(element);
  const outside = (c: { left: number; right: number; top: number; bottom: number }) =>
    box.right <= c.left || box.left >= c.right || box.bottom <= c.top || box.top >= c.bottom;
  const page = { left: 0, right: document.documentElement.clientWidth, top: -Infinity, bottom: Infinity };
  if (outside(page)) return true;
  for (let el = element.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
    if (clips && outside(Element.prototype.getBoundingClientRect.call(el))) return true;
  }
  return false;
}

/** Decoration by its author's choice: an empty `alt`, a presentation role, or inside `aria-hidden`. */
export function isDecorative(element: Element): boolean {
  if (element.getAttribute('alt') === '') return true;
  if (/^(presentation|none)$/.test(element.getAttribute('role') ?? '')) return true;
  return element.closest('[aria-hidden="true"]') !== null;
}

/** How an image loads late: `loading="lazy"`, or a script that swaps in a `data-src` (lazysizes and the like). */
export function lazyOf(img: HTMLImageElement): ImageFacts['lazy'] {
  if (img.loading === 'lazy') return 'native';
  const data = img.dataset;
  const swapped = data.src ?? data.srcset ?? data.lazySrc ?? data.original ?? data.lazy;
  return swapped !== undefined || /lazy/i.test(img.className) ? 'script' : undefined;
}

export interface ImageFacts {
  selector: string;
  hidden?: true;
  offscreen?: true;
  decorative?: true;
  lazy?: 'native' | 'script';
  /** A script-loaded image still showing its placeholder: no source, a data URL or a pixel. */
  pending?: true;
}

/** What the visual agent needs to judge an image: whether it shows, decorates and has loaded. */
export function imageFacts(img: HTMLImageElement, h: Helpers): ImageFacts {
  const lazy = h.lazyOf(img);
  const src = img.currentSrc || img.src;
  const placeholder = !src || src.startsWith('data:') || (img.complete && img.naturalWidth <= 2);
  const flags = {
    hidden: !h.isShown(img),
    offscreen: h.offscreen(img),
    decorative: h.isDecorative(img),
    pending: lazy === 'script' && placeholder,
  };
  return {
    selector: h.selectorOf(img),
    ...Object.fromEntries(Object.entries(flags).filter(([, on]) => on)),
    ...(lazy ? { lazy } : {}),
  };
}

export interface LayoutLimits {
  images: number;
  interactive: number;
  navigation: number;
  text: number;
}

export interface NavigationLink {
  name: string;
  to: string;
  shown: boolean;
}

export interface PageLayout {
  viewportWidth: number;
  documentWidth: number;
  documentHeight: number;
  /** The viewport meta tag's content; absent without one. */
  viewportMeta?: string;
  images: ({
    src: string;
    complete: boolean;
    naturalWidth: number;
    naturalHeight: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } & ImageFacts)[];
  interactive: ({
    tag: string;
    role?: string;
    name: string;
    selector: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } & TargetFlags)[];
  navigation: NavigationLink[];
  imagesTotal: number;
  interactiveTotal: number;
  navigationTotal: number;
}

/**
 * Where a link leads, as navigation parity compares it: its path and query,
 * with the origin when it leaves the site, or its fragment when it stays on
 * the page. None for links that run script, write an email or call.
 */
export function destinationOf(a: HTMLAnchorElement): string | undefined {
  const raw = a.getAttribute('href') ?? '';
  if (/^(?:javascript|mailto|tel):/i.test(raw)) return undefined;
  const url = new URL(a.href);
  const sameSite = url.origin === location.origin;
  if ((raw.startsWith('#') || (sameSite && url.pathname === location.pathname)) && url.hash) return url.hash;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
  return `${sameSite ? '' : url.origin}${path}${url.search}`;
}

/**
 * The destinations of the page's navigation: links in `nav`, a navigation
 * landmark or the header, each once in document order, since a header often
 * repeats the navigation's links. A destination shows when any of its links shows.
 */
export function navigationOf(textMax: number, h: Helpers): NavigationLink[] {
  const links = new Map<string, NavigationLink>();
  for (const a of document.querySelectorAll<HTMLAnchorElement>(
    'nav a[href], [role="navigation"] a[href], header a[href]',
  )) {
    const to = h.destinationOf(a);
    if (to === undefined) continue;
    const known = links.get(to);
    const name = (a.getAttribute('aria-label') ?? a.innerText).replace(/\s+/g, ' ').trim();
    if (known) {
      known.shown ||= h.isShown(a);
      // A logo often comes first with no text; the navigation's own link names the destination.
      known.name ||= name.slice(0, textMax);
      continue;
    }
    links.set(to, { name: name.slice(0, textMax), to: to.slice(0, textMax), shown: h.isShown(a) });
  }
  return [...links.values()];
}

/** Widths, the viewport meta tag, images with their natural and rendered sizes, and interactive elements as targets. */
export function readLayout(limits: LayoutLimits, h: Helpers): PageLayout {
  const root = document.documentElement;
  const box = (el: Element) => {
    const r = Element.prototype.getBoundingClientRect.call(el);
    return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
  };
  const images = [...document.images];
  const interactive = [
    ...document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])',
    ),
  ];
  const meta = [...document.querySelectorAll('meta[name="viewport" i]')].at(-1)?.getAttribute('content');
  const links = h.navigationOf(limits.text, h);
  return {
    viewportWidth: root.clientWidth,
    documentWidth: root.scrollWidth,
    documentHeight: root.scrollHeight,
    ...(meta === null || meta === undefined ? {} : { viewportMeta: meta.slice(0, limits.text) }),
    images: images.slice(0, limits.images).map((img) => {
      const src = img.currentSrc || img.src;
      return {
        // A data URL can hold a whole image: its type is enough.
        src: src.startsWith('data:') ? src.slice(0, src.search(/[,;]/) + 1 || 40) : src.slice(0, 2_000),
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        ...box(img),
        ...h.imageFacts(img, h),
      };
    }),
    interactive: interactive.slice(0, limits.interactive).map((el) => {
      const role = el.getAttribute('role') ?? undefined;
      const label = el.getAttribute('aria-label') ?? (el instanceof HTMLElement ? el.innerText : '');
      const name = label.replace(/\s+/g, ' ').trim().slice(0, limits.text);
      const tag = el.tagName.toLowerCase();
      return {
        tag,
        ...(role ? { role } : {}),
        name,
        selector: h.selectorOf(el),
        ...box(el),
        ...h.targetFlags(el, h),
      };
    }),
    navigation: links.slice(0, limits.navigation),
    imagesTotal: images.length,
    interactiveTotal: interactive.length,
    navigationTotal: links.length,
  };
}

export interface OverflowCause {
  selector: string;
  tag: string;
  /** Where its content ends, in CSS pixels from the page's left edge. */
  right: number;
  width: number;
  cause: OverflowKind;
}

/** Inside something that scrolls or clips sideways on purpose, such as a carousel, or fixed to the viewport. */
export function contained(element: Element): boolean {
  if (getComputedStyle(element).position === 'fixed') return true;
  for (let el = element.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.overflowX !== 'visible' || style.position === 'fixed') return true;
  }
  return false;
}

/** Why an element is wider than its container, from its computed styles and its parent's. */
export function wideKind(element: Element, container: number): OverflowKind {
  if (/^(IMG|VIDEO|IFRAME|CANVAS|SVG|TABLE|PRE|EMBED|OBJECT)$/.test(element.tagName.toUpperCase()))
    return 'media';
  const style = getComputedStyle(element);
  const parent = element.parentElement ? getComputedStyle(element.parentElement).display : '';
  if (parent.includes('flex') && style.minWidth === 'auto') return 'flex-item';
  if (parent.includes('grid')) return 'grid-item';
  const width = Element.prototype.getBoundingClientRect.call(element).width;
  const root = document.documentElement.clientWidth;
  if (Math.abs(width - window.innerWidth) < 1 && window.innerWidth > root) return 'viewport-units';
  return parseFloat(style.minWidth) > container ? 'min-width' : 'width';
}

/**
 * The element where an overflow starts, from the deepest element that passes
 * the viewport: the element itself when its own content is wider than its
 * box, such as a long URL, or the nearest ancestor wider than its container.
 */
export function causeOf(leaf: Element, h: Helpers): { element: Element; cause: OverflowKind } {
  if (leaf.clientWidth > 0 && leaf.scrollWidth > leaf.clientWidth + 1) {
    const wraps = !/^(nowrap|pre)$/.test(getComputedStyle(leaf).whiteSpace);
    return { element: leaf, cause: wraps ? 'text' : 'no-wrap' };
  }
  for (
    let el = leaf;
    el.parentElement && el.parentElement !== document.documentElement;
    el = el.parentElement
  ) {
    const container = el.parentElement.clientWidth;
    if (Element.prototype.getBoundingClientRect.call(el).width > container + 1)
      return { element: el, cause: h.wideKind(el, container) };
  }
  // Nothing is wider than its container: an offset, a margin or a transform pushes it out.
  return { element: leaf, cause: 'position' };
}

/** What makes the page wider than the viewport, none when it fits: each cause once, up to `max`. */
export function readOverflow(max: number, h: Helpers): { causes: OverflowCause[]; total: number } {
  const root = document.documentElement;
  const limit = root.clientWidth + 1;
  if (root.scrollWidth <= limit) return { causes: [], total: 0 };
  const reach = (el: Element) => {
    const r = Element.prototype.getBoundingClientRect.call(el);
    // An element that scrolls or clips its own content keeps it inside its box.
    const content = getComputedStyle(el).overflowX === 'visible' ? el.scrollWidth : 0;
    return r.left + window.scrollX + Math.max(r.width, content);
  };
  const past = new Set(
    [...document.body.querySelectorAll('*')].filter(
      (el) => reach(el) > limit && h.isShown(el) && !h.contained(el),
    ),
  );
  const leaves = [...past].filter((el) => ![...el.children].some((child) => past.has(child)));
  const causes = new Map<Element, OverflowCause>();
  for (const leaf of leaves) {
    const { element, cause } = h.causeOf(leaf, h);
    const width = Element.prototype.getBoundingClientRect.call(element).width;
    const tag = element.tagName.toLowerCase();
    causes.set(element, {
      selector: h.selectorOf(element),
      tag,
      right: Math.round(reach(element)),
      width,
      cause,
    });
  }
  return { causes: [...causes.values()].slice(0, max), total: causes.size };
}

export interface TextSizes {
  /** Characters of visible text. */
  chars: number;
  /** Characters of visible text below the small size. */
  smallChars: number;
  smallestPx?: number;
  /** The page's zoom when it is not 1, as a page without a mobile viewport shrunk to fit a phone. */
  scale?: number;
  /** Where most of the small text is. */
  samples: { selector: string; fontSizePx: number; chars: number }[];
}

/** The computed font size of a text node's element, and whether it shows. */
export function textFacts(parent: Element, h: Helpers): { sizePx: number; shown: boolean } {
  const skipped = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName);
  return { sizePx: parseFloat(getComputedStyle(parent).fontSize), shown: !skipped && h.isShown(parent) };
}

/**
 * How much of the visible text shows below `smallPx`, and where, by the
 * characters it holds. Sizes are as shown: the computed size times the page's
 * zoom, so a page shrunk to fit a phone shows its text smaller.
 */
export function readTextSizes(
  { smallPx, samples, maxNodes }: { smallPx: number; samples: number; maxNodes: number },
  h: Helpers,
): TextSizes {
  const seen = new Map<Element, { sizePx: number; shown: boolean; chars: number }>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), n = 0; node && n < maxNodes; node = walker.nextNode(), n++) {
    const parent = node.parentElement;
    if (!parent) continue;
    const entry = seen.get(parent) ?? { ...h.textFacts(parent, h), chars: 0 };
    entry.chars += (node.textContent ?? '').trim().length;
    seen.set(parent, entry);
  }
  const scale = window.visualViewport?.scale ?? 1;
  const shown = [...seen]
    .filter(([, e]) => e.shown && e.chars > 0)
    .map(([el, e]) => [el, { ...e, sizePx: Math.round(e.sizePx * scale * 10) / 10 }] as const);
  const small = shown.filter(([, e]) => e.sizePx < smallPx).sort((x, y) => y[1].chars - x[1].chars);
  return {
    chars: shown.reduce((sum, [, e]) => sum + e.chars, 0),
    smallChars: small.reduce((sum, [, e]) => sum + e.chars, 0),
    ...(small.length > 0 ? { smallestPx: Math.min(...small.map(([, e]) => e.sizePx)) } : {}),
    ...(Math.abs(scale - 1) > 0.01 ? { scale: Math.round(scale * 100) / 100 } : {}),
    samples: small
      .slice(0, samples)
      .map(([el, e]) => ({ selector: h.selectorOf(el), fontSizePx: e.sizePx, chars: e.chars })),
  };
}

/**
 * The fixed or stuck sticky element that holds `element`, if any: a sticky
 * element counts only where it sticks, not at its place in the flow.
 */
export function pinned(element: Element, cache: Map<Element, Element | null>): Element | null {
  const chain: Element[] = [];
  let found: Element | null = null;
  for (let el: Element | null = element; el && el !== document.body; el = el.parentElement) {
    const known = cache.get(el);
    if (known !== undefined) {
      found = known;
      break;
    }
    chain.push(el);
    const style = getComputedStyle(el);
    const box = Element.prototype.getBoundingClientRect.call(el);
    const stuckTop = Math.abs(box.top - parseFloat(style.top)) < 1;
    const stuckBottom = Math.abs(window.innerHeight - box.bottom - parseFloat(style.bottom)) < 1;
    if (style.position === 'fixed' || (style.position === 'sticky' && (stuckTop || stuckBottom))) {
      found = el;
      break;
    }
  }
  for (const el of chain) cache.set(el, found);
  return found;
}

/** The share of the viewport that fixed and stuck sticky elements cover, by hit tests on a grid of `cell` pixels. */
export function coverage(cell: number, h: Helpers): { pct: number; elements: Element[] } {
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  const cache = new Map<Element, Element | null>();
  const covering = new Set<Element>();
  let points = 0;
  let hits = 0;
  for (let y = cell / 2; y < height; y += cell) {
    for (let x = cell / 2; x < width; x += cell) {
      points++;
      const top = document.elementFromPoint(x, y);
      const pin = top ? h.pinned(top, cache) : null;
      if (pin) covering.add(pin);
      if (pin) hits++;
    }
  }
  return { pct: points > 0 ? (hits / points) * 100 : 0, elements: [...covering] };
}

export interface StickyCoverage {
  /** The largest share of the viewport covered at the positions measured, in percent. */
  maxCoveragePct: number;
  /** Where it was measured. */
  scrollY: number;
  elements: { selector: string; position: string; x: number; y: number; width: number; height: number }[];
}

/**
 * Scrolls to a quarter, half and three quarters of the page, lets scroll
 * handlers show or hide what they manage, and measures the coverage at each;
 * then returns to the top. A page that does not scroll is measured where it is.
 */
export function* readStickyCoverage(
  { cell, settleMs, maxElements }: { cell: number; settleMs: number; maxElements: number },
  h: Helpers,
): Steps<StickyCoverage> {
  const travel = document.documentElement.scrollHeight - window.innerHeight;
  const positions = travel > 0 ? [0.25, 0.5, 0.75].map((share) => Math.round(travel * share)) : [0];
  let best = { pct: 0, elements: [] as Element[], scrollY: positions[0] ?? 0 };
  for (const top of positions) {
    window.scrollTo({ top, behavior: 'instant' });
    yield settleMs;
    yield 'painted';
    const sample = h.coverage(cell, h);
    if (sample.pct > best.pct) best = { ...sample, scrollY: window.scrollY };
  }
  const elements = best.elements.slice(0, maxElements).map((el) => {
    const r = Element.prototype.getBoundingClientRect.call(el);
    const position = getComputedStyle(el).position;
    return { selector: h.selectorOf(el), position, x: r.x, y: r.y, width: r.width, height: r.height };
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
  return { maxCoveragePct: Math.round(best.pct * 10) / 10, scrollY: best.scrollY, elements };
}

const HELPERS: Helpers = {
  selectorOf,
  isShown,
  targetFlags,
  contained,
  causeOf,
  wideKind,
  textFacts,
  pinned,
  coverage,
  offscreen,
  isDecorative,
  lazyOf,
  imageFacts,
  destinationOf,
  navigationOf,
};

/**
 * The expression that runs `fn(arg, helpers)` in the page, with `helpers` passed by their source
 * and the browser's own built-ins in place (browser/natives.ts).
 */
export function probeWith<H extends object, A>(helpers: H, fn: (arg: A, h: H) => unknown, arg: A): string {
  const source = Object.entries(helpers).map(([name, helper]) => `${name}: ${String(helper)}`);
  return `(${String(pristine(fn))})(${JSON.stringify(arg)}, { ${source.join(', ')} })`;
}

/** Runs a probe in the page and returns what it read. */
export function runProbeWith<H extends object, A, R>(
  page: Page,
  helpers: H,
  fn: (arg: A, h: H) => Steps<R> | R,
  arg: A,
): Promise<R> {
  return page.evaluate<R>(probeWith(helpers, fn, arg));
}

/** The layout's helpers, for probes built on them. */
export const LAYOUT_HELPERS: Helpers = HELPERS;

/** The expression that runs `fn(arg, helpers)` in the page. */
export function probe<A>(fn: (arg: A, h: Helpers) => unknown, arg: A): string {
  return probeWith(HELPERS, fn, arg);
}

/** Runs a probe in the page and returns what it read. */
export function runProbe<A, R>(page: Page, fn: (arg: A, h: Helpers) => Steps<R> | R, arg: A): Promise<R> {
  return runProbeWith(page, HELPERS, fn, arg);
}
