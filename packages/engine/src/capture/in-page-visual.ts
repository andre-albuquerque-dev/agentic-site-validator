/**
 * What a capture reads inside the page for the visual agent
 * (visual-defect-detection): backgrounds, posters and icons that did not
 * load, texts that look like rendering bugs or error messages, text its
 * container cuts, controls another element covers, and prices.
 *
 * Probes and helpers follow in-page-layout.ts: each helper is self-contained
 * and calls only the helpers passed to it, so `probeWith` can join their
 * source into one expression.
 */
import type { Steps } from '../browser/natives.ts';
import { LAYOUT_HELPERS, type Helpers } from './in-page-layout.ts';

export type MediaKind = 'background' | 'poster' | 'icon' | 'sprite';
/** Where a text shows: what tells an error message from content that mentions an error. */
export type TextContext = 'alert' | 'title' | 'heading' | 'main' | 'other';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FailedMedia extends Box {
  kind: MediaKind;
  url: string;
  /** Why it did not load, as the browser said, or that its symbol does not exist. */
  failed: string;
  selector: string;
}

export interface FoundText {
  text: string;
  selector: string;
  context: TextContext;
  /** Characters in the block the text sits in: a long paragraph is content, not a message. */
  blockChars: number;
}

export interface ClippedText {
  /** The element that cuts the text. */
  selector: string;
  text: string;
  axis: 'x' | 'y';
  cutPx: number;
}

export interface CoveredControl extends Box {
  selector: string;
  name: string;
  /** The element on top of the control's center. */
  by: string;
}

export interface FoundPrice {
  text: string;
  selector: string;
  /** Struck through or marked as the price before a discount. */
  old?: true;
  /** Shows a floating-point tail, read before redaction can hide it. */
  tail?: true;
  /** Prices that share a container, such as an old and a new one, share a group. */
  group?: number;
}

/** A medium the page shows, and why it did not load when the page itself says so. */
interface Medium {
  kind: MediaKind;
  url: string;
  el: Element;
  why?: string;
}

export interface VisualHelpers extends Helpers {
  pathOf(element: Element): string;
  boxOf(element: Element): Box;
  urlsIn(value: string): string[];
  media(item: Medium, failed: string, h: VisualHelpers): FailedMedia;
  candidate(node: Node, filter: RegExp, exclude: RegExp, h: VisualHelpers): Element | undefined;
  textContext(element: Element): TextContext;
  blockChars(element: Element): number;
  inAddress(node: Node): boolean;
  clipperOf(element: Element): Element | undefined;
  clipCut(
    element: Element,
    clipper: Element,
    tolerancePx: number,
  ): { axis: 'x' | 'y'; px: number } | undefined;
  ellipsized(element: Element, clipper: Element): boolean;
  collapsible(clipper: Element): boolean;
  coveredBy(target: Element, cache: Map<Element, Element | null>, h: VisualHelpers): Element | undefined;
  coveredOnScreen(pending: Set<Element>, textMax: number, h: VisualHelpers): CoveredControl[];
  clipOf(element: Element, tolerancePx: number, h: VisualHelpers): ClippedText | undefined;
  priceIsOld(element: Element): boolean;
}

/**
 * A selector that finds this element and no other: its whole path, from the nearest id the page uses
 * once. A scenario acts on an element and reads it again by it; `selectorOf`, short enough for a
 * finding to show, can match several.
 */
export function pathOf(element: Element): string {
  const parts: string[] = [];
  for (let el: Element | null = element; el; el = el.parentElement) {
    const id = el.id ? `#${CSS.escape(el.id)}` : '';
    if (id && document.querySelectorAll(id).length === 1) {
      parts.unshift(id);
      break;
    }
    const { localName, parentElement } = el;
    const alike = [...(parentElement?.children ?? [])].filter((s) => s.localName === localName);
    const nth = parentElement ? `:nth-of-type(${String(alike.indexOf(el) + 1)})` : '';
    parts.unshift(`${CSS.escape(localName)}${nth}`);
  }
  return parts.join(' > ');
}

/** The element's box in page coordinates. */
export function boxOf(element: Element): Box {
  const r = Element.prototype.getBoundingClientRect.call(element);
  return { x: r.x + window.scrollX, y: r.y + window.scrollY, width: r.width, height: r.height };
}

/** The absolute URLs in a CSS value such as `background-image`, without data URLs. */
export function urlsIn(value: string): string[] {
  const urls: string[] = [];
  for (const match of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)) {
    const raw = match[2] ?? '';
    if (raw && !raw.startsWith('data:')) urls.push(new URL(raw, document.baseURI).href);
  }
  return urls;
}

export function media({ kind, url, el }: Medium, failed: string, h: VisualHelpers): FailedMedia {
  return { kind, url: url.slice(0, 2_000), failed, selector: h.selectorOf(el), ...h.boxOf(el) };
}

export interface MediaArgs {
  /** The page's failed requests: URL to why. */
  failed: Record<string, string>;
  maxElements: number;
  max: number;
}

/** Shown backgrounds, video posters and SVG icons whose image did not load, out of all of them. */
export function readMedia(
  { failed, maxElements, max }: MediaArgs,
  h: VisualHelpers,
): { media: FailedMedia[]; total: number; failedTotal: number } {
  const found: FailedMedia[] = [];
  const shows = (el: Element) => h.isShown(el) && !h.offscreen(el);
  const elements = [...document.body.querySelectorAll('*')].slice(0, maxElements);
  const backgrounds = elements.flatMap((el): Medium[] => {
    const urls = h.urlsIn(getComputedStyle(el).backgroundImage);
    return urls.length > 0 && shows(el) ? urls.map((url) => ({ kind: 'background', url, el })) : [];
  });
  const posters = [...document.querySelectorAll('video[poster]')].filter(shows).map((el): Medium => {
    const url = new URL(el.getAttribute('poster') ?? '', document.baseURI).href;
    return { kind: 'poster', url, el };
  });
  const icons = [...document.querySelectorAll('svg use')].flatMap((use): Medium[] => {
    const svg = use.closest('svg');
    if (!svg || !shows(svg)) return [];
    const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
    if (href.startsWith('#')) {
      const missing = document.getElementById(href.slice(1)) === null;
      return [{ kind: 'icon', url: href, el: svg, ...(missing ? { why: 'no element has this id' } : {}) }];
    }
    const url = new URL(href, document.baseURI);
    url.hash = '';
    return [{ kind: 'sprite', url: url.href, el: svg }];
  });
  const all = [...backgrounds, ...posters, ...icons];
  for (const item of all) {
    const why = item.why ?? failed[item.url];
    if (why !== undefined) found.push(h.media(item, why, h));
  }
  return { media: found.slice(0, max), total: all.length, failedTotal: found.length };
}

/** The element of a text node worth reading: it matches the filter, is not code or a field, and shows. */
export function candidate(
  node: Node,
  filter: RegExp,
  exclude: RegExp,
  h: VisualHelpers,
): Element | undefined {
  const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
  const parent = node.parentElement;
  if (!parent || !filter.test(text) || exclude.test(text)) return undefined;
  const code = parent.closest(
    'pre, code, kbd, samp, textarea, script, style, noscript, template, [contenteditable]',
  );
  return code === null && h.isShown(parent) ? parent : undefined;
}

/** Strong context first: an alert or error styling, the main heading, another heading, then the main content. */
export function textContext(element: Element): TextContext {
  const alert =
    '[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"], ' +
    ':not(html, body)[class*="error" i], :not(html, body)[class*="alert" i]';
  if (element.closest(alert)) return 'alert';
  if (element.closest('h1')) return 'title';
  if (element.closest('h2, h3, h4, h5, h6, [role="heading"]')) return 'heading';
  return element.closest('main, [role="main"]') ? 'main' : 'other';
}

/** The characters of the nearest block around the element. */
export function blockChars(element: Element): number {
  let el = element;
  while (el.parentElement && /^(inline|contents)$/.test(getComputedStyle(el).display)) el = el.parentElement;
  return el.textContent.replace(/\s+/g, ' ').trim().length;
}

/** Whether the text is a dotted piece of an address the markup breaks up, as "verTelaLogin.do" after "sigaa/" and a <wbr>. */
export function inAddress(node: Node): boolean {
  if (!/^[\w-]+(?:\.[\w-]+)+$/.test((node.textContent ?? '').trim())) return false;
  let before = node.previousSibling;
  while (before && !before.textContent) before = before.previousSibling;
  return /\w\/$/.test(before?.textContent ?? '');
}

export interface TextArgs {
  source: string;
  flags: string;
  /** Texts the filter matches that are never defects, such as hostnames. */
  exclude: string;
  max: number;
  maxNodes: number;
  /** The main content's text is kept when it is this short: an error may have replaced it. */
  mainMax: number;
}

/** Visible texts that match the filter, each element and text once, and the main content's text when it is short. */
export function readTexts(
  { source, flags, exclude, max, maxNodes, mainMax }: TextArgs,
  h: VisualHelpers,
): { texts: FoundText[]; total: number; mainText?: string } {
  const filter = new RegExp(source, flags);
  const skip = new RegExp(exclude, 'i');
  const found = new Map<string, FoundText>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), n = 0; node && n < maxNodes; node = walker.nextNode(), n++) {
    const parent = h.candidate(node, filter, skip, h);
    if (!parent || h.inAddress(node)) continue;
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const selector = h.selectorOf(parent);
    const entry = { text, selector, context: h.textContext(parent), blockChars: h.blockChars(parent) };
    found.set(`${selector}\n${text}`, entry);
  }
  const main = document.querySelector('main, [role="main"]') ?? document.body;
  const mainText = main instanceof HTMLElement ? main.innerText.replace(/\s+/g, ' ').trim() : '';
  return {
    texts: [...found.values()].slice(0, max),
    total: found.size,
    ...(mainText.length <= mainMax ? { mainText } : {}),
  };
}

/** The element itself or the nearest ancestor that hides what overflows it, on either axis. */
export function clipperOf(element: Element): Element | undefined {
  for (let el: Element | null = element; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (/^(hidden|clip)$/.test(style.overflowX) || /^(hidden|clip)$/.test(style.overflowY)) return el;
  }
  return undefined;
}

/**
 * How far the clipper cuts the element's text, on the axis it cuts most: the
 * text's extent against the clipper's padding box, where overflow is cut.
 * Text wholly outside is hidden on purpose, as a closed panel is.
 */
export function clipCut(
  element: Element,
  clipper: Element,
  tolerancePx: number,
): { axis: 'x' | 'y'; px: number } | undefined {
  const range = document.createRange();
  range.selectNodeContents(element);
  const t = range.getBoundingClientRect();
  const c = Element.prototype.getBoundingClientRect.call(clipper);
  const left = c.left + clipper.clientLeft;
  const top = c.top + clipper.clientTop;
  const [right, bottom] = [left + clipper.clientWidth, top + clipper.clientHeight];
  const style = getComputedStyle(clipper);
  const clipsX = /^(hidden|clip)$/.test(style.overflowX) && t.right > left && t.left < right;
  const clipsY = /^(hidden|clip)$/.test(style.overflowY) && t.bottom > top && t.top < bottom;
  const x = clipsX ? Math.max(0, left - t.left, t.right - right) : 0;
  const y = clipsY ? Math.max(0, top - t.top, t.bottom - bottom) : 0;
  if (Math.max(x, y) <= tolerancePx) return undefined;
  return x >= y ? { axis: 'x', px: x } : { axis: 'y', px: y };
}

/** Cut on purpose with an ellipsis or a line clamp. */
export function ellipsized(element: Element, clipper: Element): boolean {
  return [element, clipper].some((el) => {
    const style = getComputedStyle(el);
    const clamp = style.getPropertyValue('-webkit-line-clamp');
    return style.textOverflow === 'ellipsis' || (clamp !== '' && clamp !== 'none');
  });
}

/**
 * Cut on purpose some other way: visually hidden text such as `.sr-only`, a
 * carousel or ticker that scrolls by script, named so by its classes or its
 * `aria-roledescription`, or a section that a "read more" control beside it
 * expands.
 */
export function collapsible(clipper: Element): boolean {
  const box = Element.prototype.getBoundingClientRect.call(clipper);
  if (box.width <= 2 || box.height <= 2) return true;
  const slider =
    '[class*="carousel" i], [class*="slider" i], [class*="swiper" i], [class*="slick" i], [class*="splide" i], ' +
    '[class*="marquee" i], [class*="ticker" i], [class*="scroller" i], [aria-roledescription]';
  if (clipper.closest(slider)) return true;
  const controls = clipper.parentElement?.querySelectorAll(
    ':scope > button, :scope > a, :scope > [role="button"], :scope > [aria-expanded]',
  );
  return [...(controls ?? [])].some(
    (control) =>
      control.getAttribute('aria-expanded') === 'false' ||
      /read more|show more|leia mais|ver mais|saiba mais|mostrar más|ver más|leer más/i.test(
        control.textContent,
      ),
  );
}

export interface ClipArgs {
  max: number;
  maxNodes: number;
  tolerancePx: number;
}

/** Visible text cut by its own box or an ancestor's, without an ellipsis: each clipper once. */
export function readClipped(
  { max, maxNodes, tolerancePx }: ClipArgs,
  h: VisualHelpers,
): { clipped: ClippedText[]; total: number } {
  const parents = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), n = 0; node && n < maxNodes; node = walker.nextNode(), n++) {
    if (node.parentElement && (node.textContent ?? '').trim()) parents.add(node.parentElement);
  }
  const found = new Map<string, ClippedText>();
  for (const el of parents) {
    const clip = h.clipOf(el, tolerancePx, h);
    if (clip && !found.has(clip.selector)) found.set(clip.selector, clip);
  }
  return { clipped: [...found.values()].slice(0, max), total: found.size };
}

/** How the element's text is cut, unless it is cut on purpose or does not show. */
export function clipOf(element: Element, tolerancePx: number, h: VisualHelpers): ClippedText | undefined {
  if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(element.tagName)) return undefined;
  const clipper = h.clipperOf(element);
  if (!clipper || !h.isShown(element) || h.offscreen(element)) return undefined;
  const cut = h.clipCut(element, clipper, tolerancePx);
  if (!cut || h.ellipsized(element, clipper) || h.collapsible(clipper)) return undefined;
  const text = element.textContent.replace(/\s+/g, ' ').trim().slice(0, 120);
  return { selector: h.selectorOf(clipper), text, axis: cut.axis, cutPx: Math.round(cut.px) };
}

/**
 * The element on top of the target's center when it is unrelated to the
 * target: not inside it, around it or its label, and not an overlay by
 * design, such as a fixed header, a tooltip, a menu or a dialog.
 */
export function coveredBy(
  target: Element,
  cache: Map<Element, Element | null>,
  h: VisualHelpers,
): Element | undefined {
  // The element on top of a box's center, unless it is the target, an ancestor,
  // a descendant or its label. Declared here, not as a module helper: the page
  // code is serialized one function at a time, so it must stay inside this one.
  const unrelatedTop = (r: DOMRect): Element | undefined => {
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!top || target.contains(top) || top.contains(target)) return undefined;
    if (top.closest('label')?.control === target) return undefined;
    return top;
  };
  // A link that wraps has a box per line, and the center of the box around them
  // can fall on the text after it: the control is covered only when the center
  // of none of its lines takes the click.
  const lines = [...target.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  let hit: Element | undefined;
  for (const r of lines.length > 0 ? lines : [Element.prototype.getBoundingClientRect.call(target)]) {
    const top = unrelatedTop(r);
    if (!top) return undefined;
    hit ??= top;
  }
  if (!hit) return undefined;
  const overlay = hit.closest('[role="tooltip"], [role="dialog"], [role="menu"], [role="listbox"], dialog');
  return overlay === null && h.pinned(hit, cache) === null ? hit : undefined;
}

export interface CoverArgs {
  maxScreens: number;
  settleMs: number;
  max: number;
  maxTargets: number;
  textMax: number;
}

/**
 * Controls whose center another element covers, tested a screen at a time
 * as the page scrolls, since only what is in the viewport can be hit; then
 * back to the top.
 */
export function* readCovered(
  { maxScreens, settleMs, max, maxTargets, textMax }: CoverArgs,
  h: VisualHelpers,
): Steps<{ covered: CoveredControl[]; total: number; tested: number }> {
  const targets = [
    ...document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]',
    ),
  ]
    .slice(0, maxTargets)
    .filter((el) => h.isShown(el) && !h.offscreen(el));
  const pending = new Set(targets);
  const covered: CoveredControl[] = [];
  for (let screen = 0; screen < maxScreens && pending.size > 0; screen++) {
    const top = screen * window.innerHeight;
    if (screen > 0 && top >= document.documentElement.scrollHeight) break;
    window.scrollTo({ top, behavior: 'instant' });
    yield settleMs;
    yield 'painted';
    covered.push(...h.coveredOnScreen(pending, textMax, h));
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  return { covered: covered.slice(0, max), total: covered.length, tested: targets.length - pending.size };
}

/** Tests the pending controls whose center is in the viewport now, and takes them off the list. */
export function coveredOnScreen(pending: Set<Element>, textMax: number, h: VisualHelpers): CoveredControl[] {
  // Sticky elements stick by scroll position: what is pinned is read again on every screen.
  const cache = new Map<Element, Element | null>();
  const covered: CoveredControl[] = [];
  for (const target of pending) {
    const r = Element.prototype.getBoundingClientRect.call(target);
    const middle = r.top + r.height / 2;
    if (middle < 0 || middle >= window.innerHeight) continue;
    pending.delete(target);
    const by = h.coveredBy(target, cache, h);
    if (!by) continue;
    const label =
      target.getAttribute('aria-label') ?? (target instanceof HTMLElement ? target.innerText : '');
    const name = label.replace(/\s+/g, ' ').trim().slice(0, textMax);
    covered.push({ selector: h.selectorOf(target), name, by: h.selectorOf(by), ...h.boxOf(target) });
  }
  return covered;
}

/** Struck through, inside `del` or `s`, or named as the price before a discount by its classes. */
export function priceIsOld(element: Element): boolean {
  if (element.closest('del, s, strike')) return true;
  const named = /(?:^|[\s_-])(?:old|was|compare|regular|original|antes|before|crossed|strike)(?=$|[\s_-])/i;
  for (let el: Element | null = element, n = 0; el && n < 3; el = el.parentElement, n++) {
    if (getComputedStyle(el).textDecorationLine.includes('line-through')) return true;
    if (named.test(el.getAttribute('class') ?? '')) return true;
  }
  return false;
}

export interface PriceArgs {
  selector: string;
  /** What a price shows: an amount, a currency or a value that failed to render. */
  value: string;
  /** One amount, thousands and decimals included: an element that shows two holds two prices. */
  amount: string;
  /** A floating-point tail. */
  tail: string;
  /** A container of more prices than this is a list, not one product's prices. */
  groupMax: number;
  max: number;
  maxElements: number;
  textMax: number;
}

/**
 * The page's prices: the elements its markup names as prices that show a
 * value, each the outermost whose visible text holds one amount at most, so
 * a currency symbol in its own span stays with its amount, and an old and a
 * new price in one container are two.
 */
export function readPrices(
  { selector, value, amount, tail, groupMax, max, maxElements, textMax }: PriceArgs,
  h: VisualHelpers,
): { prices: FoundPrice[]; total: number; lang?: string } {
  const shows = new RegExp(value);
  const amounts = new RegExp(amount, 'g');
  const tails = new RegExp(tail);
  const visible = (el: Element) => (el instanceof HTMLElement ? el.innerText : el.textContent);
  const single = [...document.querySelectorAll(selector)]
    .slice(0, maxElements)
    .filter(
      (el) => h.isShown(el) && shows.test(visible(el)) && (visible(el).match(amounts) ?? []).length <= 1,
    );
  const items = single.filter((el) => !single.some((o) => o !== el && o.contains(el)));
  const groups = new Map<Element, number>();
  // The nearest container, up to five levels, that holds another price: a group when it holds few.
  const groupOf = (el: Element) => {
    for (let up = el.parentElement, n = 0; up && n < 5; up = up.parentElement, n++) {
      const container = up;
      const held = items.filter((o) => container.contains(o)).length;
      if (held < 2) continue;
      if (held > groupMax) return undefined;
      if (!groups.has(container)) groups.set(container, groups.size);
      return groups.get(container);
    }
    return undefined;
  };
  const lang = document.documentElement.lang.trim();
  return {
    prices: items.slice(0, max).map((el) => {
      const group = groupOf(el);
      return {
        text: visible(el).replace(/\s+/g, ' ').trim().slice(0, textMax),
        selector: h.selectorOf(el),
        ...(h.priceIsOld(el) ? { old: true as const } : {}),
        ...(tails.test(visible(el)) ? { tail: true as const } : {}),
        ...(group === undefined ? {} : { group }),
      };
    }),
    total: items.length,
    ...(lang ? { lang: lang.slice(0, 35) } : {}),
  };
}

export const VISUAL_HELPERS: VisualHelpers = {
  ...LAYOUT_HELPERS,
  pathOf,
  boxOf,
  urlsIn,
  media,
  candidate,
  textContext,
  blockChars,
  inAddress,
  clipperOf,
  clipCut,
  ellipsized,
  collapsible,
  coveredBy,
  coveredOnScreen,
  clipOf,
  priceIsOld,
};
