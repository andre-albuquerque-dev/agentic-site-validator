/**
 * What a capture reads inside the page to judge its design (ADR-0043): the
 * size, spacing and alignment of its text, its hierarchy, colors, pictures
 * and controls, and how its layout is written. Each fact is one number, null
 * when the page has nothing to read it from.
 *
 * Sizes are what a visitor sees: a page that a phone zooms out, for lack of a
 * mobile viewport, has its text and controls measured as small as they show.
 *
 * Probes and helpers follow in-page-layout.ts: each helper is self-contained
 * and calls only the helpers passed to it.
 */
import type { DesignExample, DesignFacts } from '../schemas/capture.ts';
import { LAYOUT_HELPERS, type Helpers } from './in-page-layout.ts';

export interface DesignLimits {
  /** Text nodes and elements read, at most. */
  textNodes: number;
  elements: number;
  /** The screens from the top where a first look goes. */
  screens: number;
}

export const DESIGN_LIMITS: DesignLimits = { textNodes: 6_000, elements: 8_000, screens: 2 };

/** An element with text of its own, as it shows. */
interface TextBlock {
  element: Element;
  chars: number;
  /** On the visitor's screen, in CSS pixels. */
  size: number;
  /** Line height over font size, and characters per line; undefined unless it is a paragraph of two lines or more. */
  leading: number | undefined;
  perLine: number | undefined;
  align: string;
  family: string;
  color: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

export interface DesignHelpers extends Helpers {
  roots(): (Document | ShadowRoot)[];
  every(selector: string, h: DesignHelpers): Element[];
  zoom(): number;
  textBlock(element: Element, h: DesignHelpers): TextBlock | undefined;
  textBlocks(limits: DesignLimits, h: DesignHelpers): TextBlock[];
  share(blocks: readonly TextBlock[], of: (b: TextBlock) => boolean): number | null;
  common(blocks: readonly TextBlock[], key: (b: TextBlock) => string): [value: string, chars: number][];
  part(some: readonly unknown[], all: readonly unknown[]): number | null;
  areaOnScreen(element: Element, screens: number): number;
  rgba(color: string): Rgba;
  luminance(color: Rgba): number;
  contrast(a: Rgba, b: Rgba, h: DesignHelpers): number;
  hueOf(color: Rgba): number | undefined;
  behind(element: Element): Element[];
  groundOf(layers: readonly Element[], h: DesignHelpers): Rgba | undefined;
  isFaint(block: TextBlock, h: DesignHelpers): boolean;
  isSmall: (block: TextBlock) => boolean;
  isUnset: (block: TextBlock) => boolean;
  isLong: (block: TextBlock) => boolean;
  isBrowserLink: (block: TextBlock) => boolean;
  images(h: DesignHelpers): HTMLImageElement[];
  isBlurred: (image: HTMLImageElement) => boolean;
  isStretched: (image: HTMLImageElement) => boolean;
  controls(h: DesignHelpers): Element[];
  isPlainControl: (element: Element) => boolean;
  standsOut(control: Element, h: DesignHelpers): boolean;
  textDesign(blocks: readonly TextBlock[], h: DesignHelpers): TextDesign;
  crowdedPairs(seen: readonly TextBlock[], h: DesignHelpers): [TextBlock, TextBlock][];
  adSpace(screens: number, h: DesignHelpers): number;
  orderDesign(seen: readonly TextBlock[], screens: number, h: DesignHelpers): OrderDesign;
  colorDesign(
    blocks: readonly TextBlock[],
    seen: readonly TextBlock[],
    shown: readonly Element[],
    h: DesignHelpers,
  ): ColorDesign;
  pictureDesign(shown: readonly Element[], h: DesignHelpers): PictureDesign;
  controlDesign(screens: number, h: DesignHelpers): ControlDesign;
  markupDesign(h: DesignHelpers): MarkupDesign;
  saying(element: Element): string;
  example(fact: DesignExample['fact'], elements: readonly Element[], h: DesignHelpers): DesignExample[];
  examples(blocks: readonly TextBlock[], h: DesignHelpers): DesignExample[];
}

type TextDesign = Pick<
  DesignFacts,
  | 'textChars'
  | 'smallText'
  | 'typeScale'
  | 'fontFamilies'
  | 'defaultFont'
  | 'centeredText'
  | 'longLines'
  | 'lineHeight'
>;
type OrderDesign = Pick<DesignFacts, 'textBlocks' | 'crowdedText' | 'adSpace'>;
type ColorDesign = Pick<DesignFacts, 'hues' | 'defaultLinks' | 'faintText'>;
type PictureDesign = Pick<DesignFacts, 'imagery' | 'blurredImages' | 'stretchedImages'>;
type ControlDesign = Pick<DesignFacts, 'controlHeight' | 'plainControls' | 'mainActions'>;
type MarkupDesign = Pick<DesignFacts, 'obsoleteMarkup' | 'tableLayout'>;

/** The page and each open shadow root in it, where web components keep their text and buttons. */
export function roots(): (Document | ShadowRoot)[] {
  const found: (Document | ShadowRoot)[] = [document];
  for (const root of found) {
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(el.shadowRoot);
  }
  return found;
}

/** The page's elements that match, those of its web components included. */
export function every(selector: string, h: DesignHelpers): Element[] {
  return h.roots().flatMap((root) => [...root.querySelectorAll(selector)]);
}

/** What a CSS pixel of the page measures on the screen: under 1 when a phone zooms the page out to fit it. */
export function zoom(): number {
  return Math.min(1, screen.width / Math.max(1, window.innerWidth));
}

/** The element's own text as it shows; none when it is hidden or outside what the page shows. */
export function textBlock(element: Element, h: DesignHelpers): TextBlock | undefined {
  if (!h.isShown(element) || h.offscreen(element)) return undefined;
  const style = getComputedStyle(element);
  const range = document.createRange();
  range.selectNodeContents(element);
  const box = range.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return undefined;
  const size = parseFloat(style.fontSize);
  const chars = element.textContent.replace(/\s+/g, ' ').trim().length;
  const lineHeight = parseFloat(style.lineHeight) || size * 1.2;
  const lines = Math.round(box.height / lineHeight);
  const paragraph = lines >= 2 && chars >= 80;
  return {
    element,
    chars: 0,
    size: size * h.zoom(),
    leading: paragraph ? lineHeight / size : undefined,
    perLine: paragraph ? chars / lines : undefined,
    align: style.textAlign,
    family: (style.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim().toLowerCase(),
    color: style.color,
    left: box.left + window.scrollX,
    right: box.right + window.scrollX,
    top: box.top + window.scrollY,
    bottom: box.bottom + window.scrollY,
  };
}

/**
 * Each element that holds shown text of its own, with how many characters. A
 * footer's fine print is left out, small by custom, and so is code, whose
 * tokens have a font, colors and spacing of their own.
 */
export function textBlocks({ textNodes }: DesignLimits, h: DesignHelpers): TextBlock[] {
  const left = 'script, style, noscript, template, option, svg, footer, [role="contentinfo"], code, pre span';
  const seen = new Map<Element, TextBlock | undefined>();
  let read = 0;
  for (const root of h.roots()) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && read < textNodes; read++, node = walker.nextNode()) {
      const parent = node.parentElement;
      const chars = (node.textContent ?? '').replace(/\s+/g, ' ').trim().length;
      if (!parent || chars === 0 || parent.closest(left)) continue;
      if (!seen.has(parent)) seen.set(parent, h.textBlock(parent, h));
      const block = seen.get(parent);
      if (block) block.chars += chars;
    }
  }
  return [...seen.values()].filter((b) => b !== undefined);
}

/** The share of the characters whose block matches; null without text. */
export function share(blocks: readonly TextBlock[], of: (b: TextBlock) => boolean): number | null {
  let all = 0;
  let matching = 0;
  for (const b of blocks) {
    all += b.chars;
    if (of(b)) matching += b.chars;
  }
  return all === 0 ? null : matching / all;
}

/** The values a hundredth of the text or more shares, the most common first. */
export function common(
  blocks: readonly TextBlock[],
  key: (b: TextBlock) => string,
): [value: string, chars: number][] {
  const counts = new Map<string, number>();
  let all = 0;
  for (const b of blocks) {
    counts.set(key(b), (counts.get(key(b)) ?? 0) + b.chars);
    all += b.chars;
  }
  return [...counts].filter(([, chars]) => chars >= all / 100).sort((a, b) => b[1] - a[1]);
}

export function part(some: readonly unknown[], all: readonly unknown[]): number | null {
  return all.length === 0 ? null : some.length / all.length;
}

/** The part of a screen an element takes within the first ones: 1 is a whole screen. */
export function areaOnScreen(element: Element, screens: number): number {
  const box = Element.prototype.getBoundingClientRect.call(element);
  const top = box.top + window.scrollY;
  const width = Math.min(box.right, window.innerWidth) - Math.max(box.left, 0);
  const height = Math.min(top + box.height, window.innerHeight * screens) - Math.max(top, 0);
  return width <= 0 || height <= 0 ? 0 : (width * height) / (window.innerWidth * window.innerHeight);
}

/** A computed color in sRGB, from 0 to 255, and its alpha. */
export function rgba(color: string): Rgba {
  const numbers = /^rgba?\(([\d.,\s/]+)\)$/
    .exec(color)?.[1]
    ?.split(/[\s,/]+/)
    .map(Number);
  // Three numbers, and the alpha when there is one.
  if (numbers) return [...numbers, 1].slice(0, 4) as [number, number, number, number];
  // oklch(), color() and the like: painting converts them.
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) return [0, 0, 0, 0];
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const painted = [...context.getImageData(0, 0, 1, 1).data];
  return painted.map((v, i) => (i === 3 ? v / 255 : v)) as [number, number, number, number];
}

/** Relative luminance, as WCAG 2.2 defines it. */
export function luminance([r, g, b]: Rgba): number {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio of two colors, from 1 to 21 (WCAG 2.2). */
export function contrast(a: Rgba, b: Rgba, h: DesignHelpers): number {
  const [one, other] = [h.luminance(a), h.luminance(b)];
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}

/** Which of twelve hues a color has; none for a gray, a near-black, a near-white or a see-through one. */
export function hueOf([r, g, b, a]: Rgba): number | undefined {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (a < 0.5 || chroma < 50) return undefined;
  const turn =
    max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  return Math.round(turn * 2) % 12;
}

/** An element and what its center shows behind it, nearest first; its ancestors where the screen does not reach. */
export function behind(element: Element): Element[] {
  const { left, top, width, height } = Element.prototype.getBoundingClientRect.call(element);
  const root = element.getRootNode() as Document | ShadowRoot;
  const layers = root.elementsFromPoint(left + width / 2, top + height / 2);
  if (layers.includes(element)) return layers.slice(layers.indexOf(element));
  const ancestors: Element[] = [];
  const above = (el: Element) => el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null;
  for (let el: Element | null = element; el; el = above(el)) ancestors.push(el);
  return ancestors;
}

/** The first plain color of some layers, white when none paints; undefined when a picture or a gradient comes first. */
export function groundOf(layers: readonly Element[], h: DesignHelpers): Rgba | undefined {
  for (const el of layers) {
    const style = getComputedStyle(el);
    const picture = el instanceof SVGElement || /^(IMG|VIDEO|CANVAS|IFRAME)$/.test(el.tagName);
    if (picture || style.backgroundImage !== 'none') return undefined;
    const color = h.rgba(style.backgroundColor);
    if (color[3] >= 0.5) return color;
  }
  return [255, 255, 255, 1];
}

/** Text under WCAG's minimum contrast with the plain color behind it (SC 1.4.3). */
export function isFaint({ element, color, size }: TextBlock, h: DesignHelpers): boolean {
  const ground = h.groundOf(h.behind(element), h);
  if (!ground) return false;
  const [r, g, b, a] = h.rgba(color);
  const [under0, under1, under2] = ground;
  const seen: Rgba = [r * a + under0 * (1 - a), g * a + under1 * (1 - a), b * a + under2 * (1 - a), 1];
  return h.contrast(seen, ground, h) < (size >= 24 ? 3 : 4.5);
}

/** Under 14 px; 13.5 because 10.5 pt text is 14 px, and a zoom of 0.98 is not smaller text. */
export function isSmall({ size }: TextBlock): boolean {
  return size < 13.5;
}

/** Text in a font a browser falls back to when the page chooses none. */
export function isUnset({ family }: TextBlock): boolean {
  return /^(times|times new roman|serif|courier|courier new|monospace)$/.test(family);
}

/** A paragraph whose lines run over 85 characters. */
export function isLong({ perLine }: TextBlock): boolean {
  return (perLine ?? 0) > 85;
}

/** Text of a link in the browser's own blue or purple. */
export function isBrowserLink({ element, color }: TextBlock): boolean {
  return /^rgb\((0, 0, 238|85, 26, 139)\)$/.test(color) && element.closest('a[href]') !== null;
}

/** The images a page shows; under 48 px, one is an icon. */
export function images(h: DesignHelpers): HTMLImageElement[] {
  const all = h.every('img', h) as HTMLImageElement[];
  return all.filter((i) => i.naturalWidth > 1 && i.width >= 48 && h.isShown(i));
}

export function isBlurred(image: HTMLImageElement): boolean {
  return !image.currentSrc.includes('svg') && image.naturalWidth < image.width * 0.8;
}

export function isStretched(image: HTMLImageElement): boolean {
  const ratio = image.width / Math.max(1, image.height) / (image.naturalWidth / image.naturalHeight);
  return getComputedStyle(image).objectFit === 'fill' && (ratio > 1.1 || ratio < 0.9);
}

/** The fields and buttons a page shows; one of a few pixels is a carousel's dot. */
export function controls(h: DesignHelpers): Element[] {
  const fields =
    'button, select, textarea, input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="image"])';
  return h.every(fields, h).filter((c) => {
    const { width, height } = Element.prototype.getBoundingClientRect.call(c);
    return h.isShown(c) && width > 24 && height > 12;
  });
}

/** A control with the bevelled border a browser draws by default. */
export function isPlainControl(element: Element): boolean {
  return /inset|outset/.test(getComputedStyle(element).borderTopStyle);
}

/** A button with a fill that its surroundings do not have: by lightness, or by color. */
export function standsOut(control: Element, h: DesignHelpers): boolean {
  const box = Element.prototype.getBoundingClientRect.call(control);
  if (box.height * h.zoom() < 28 || box.width * h.zoom() < 60 || h.isPlainControl(control)) return false;
  const fill = h.rgba(getComputedStyle(control).backgroundColor);
  if (fill[3] < 0.5) return false;
  const ground = h.groundOf(h.behind(control).slice(1), h);
  // Over a picture, any fill stands out.
  if (!ground || h.contrast(fill, ground, h) >= 3) return true;
  const [own, around] = [h.hueOf(fill), h.hueOf(ground)];
  if (own === undefined || around === undefined) return own !== undefined;
  // Two colors a quarter of the wheel apart or more: a cyan button on a peach card.
  const apart = Math.abs(own - around);
  return Math.min(apart, 12 - apart) >= 3;
}

/** How the text is set, over the whole page. */
export function textDesign(blocks: readonly TextBlock[], h: DesignHelpers): TextDesign {
  const [body] = h.common(blocks, (b) => String(Math.round(b.size * 2) / 2));
  const first = blocks.filter((b) => b.top < window.innerHeight && b.chars >= 3);
  const largest = Math.max(0, ...first.map((b) => b.size));
  const paragraphs = blocks.filter((b) => b.leading !== undefined);
  const inParagraphs = paragraphs.reduce((sum, b) => sum + b.chars, 0);
  return {
    textChars: blocks.reduce((sum, b) => sum + b.chars, 0),
    smallText: h.share(blocks, h.isSmall),
    typeScale: body && largest > 0 ? largest / Number(body[0]) : null,
    fontFamilies: h.common(blocks, (b) => b.family).length,
    defaultFont: h.share(blocks, h.isUnset),
    centeredText: h.share(blocks, (b) => /center|justify/.test(b.align)),
    longLines: h.share(paragraphs, h.isLong),
    lineHeight:
      inParagraphs === 0
        ? null
        : paragraphs.reduce((sum, b) => sum + (b.leading ?? 0) * b.chars, 0) / inParagraphs,
  };
}

/** Each text another one crowds, with that other one. */
export function crowdedPairs(seen: readonly TextBlock[], h: DesignHelpers): [TextBlock, TextBlock][] {
  const gap = (a: TextBlock, b: TextBlock) => {
    const x = Math.max(a.left - b.right, b.left - a.right);
    const y = Math.max(a.top - b.bottom, b.top - a.bottom);
    return x < 0 && y < 0 ? Infinity : Math.max(x, y);
  };
  // A space between two words is a quarter of the text's size: closer than that, two texts read as one.
  return seen.flatMap((a): [TextBlock, TextBlock][] => {
    const near = seen.find((b) => a !== b && gap(a, b) * h.zoom() < Math.min(a.size, b.size) / 4);
    return near ? [[a, near]] : [];
  });
}

/**
 * The part of the first screens that ad networks fill or hold, from the marks their own code leaves:
 * a class such as `ad-box` is the site's word, and may name anything.
 */
export function adSpace(screens: number, h: DesignHelpers): number {
  const slots = [
    'ins.adsbygoogle, [data-google-query-id], [id^="div-gpt-ad"], iframe[id^="google_ads_iframe"]',
    'iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"], iframe[src*="criteo"]',
    '[id^="taboola-"], .OUTBRAIN',
  ].join(', ');
  const all = h.every(slots, h).filter((el) => h.isShown(el));
  const outer = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
  return Math.min(1, outer.reduce((sum, el) => sum + h.areaOnScreen(el, screens), 0) / screens);
}

/** How many texts a first look meets, how many another one crowds, and how much of it is ads. */
export function orderDesign(seen: readonly TextBlock[], screens: number, h: DesignHelpers): OrderDesign {
  return {
    textBlocks: seen.length,
    crowdedText: h.part(h.crowdedPairs(seen, h), seen),
    adSpace: h.adSpace(screens, h),
  };
}

/** The hues of text and surfaces, links left in the browser's own blue or purple, and text hard to tell from its background. */
export function colorDesign(
  blocks: readonly TextBlock[],
  seen: readonly TextBlock[],
  shown: readonly Element[],
  h: DesignHelpers,
): ColorDesign {
  const hues = new Set(h.common(seen, (b) => b.color).map(([color]) => h.hueOf(h.rgba(color))));
  for (const el of shown) {
    // A thousandth of a screen is a small button: less than that is a detail.
    if (h.areaOnScreen(el, 2) > 0.001) hues.add(h.hueOf(h.rgba(getComputedStyle(el).backgroundColor)));
  }
  hues.delete(undefined);
  // By the color of their text: a link may leave it to an element inside.
  const links = blocks.filter((b) => b.element.closest('a[href]'));
  return {
    hues: hues.size,
    defaultLinks: h.part(links.filter(h.isBrowserLink), links),
    faintText: h.share(
      seen.filter((b) => b.bottom <= window.innerHeight),
      (b) => h.isFaint(b, h),
    ),
  };
}

/** The largest picture of the first screen, and whether the page's images keep their sharpness and shape. */
export function pictureDesign(shown: readonly Element[], h: DesignHelpers): PictureDesign {
  const pictures = shown.filter(
    (el) =>
      /^(IMG|VIDEO|CANVAS|SVG)$/.test(el.tagName.toUpperCase()) ||
      /url\(|gradient/.test(getComputedStyle(el).backgroundImage),
  );
  const all = h.images(h);
  return {
    imagery: Math.min(1, Math.max(0, ...pictures.map((el) => h.areaOnScreen(el, 1)))),
    blurredImages: h.part(all.filter(h.isBlurred), all),
    stretchedImages: h.part(all.filter(h.isStretched), all),
  };
}

/** How tall and how finished the controls are, and how many buttons stand out in the first look. */
export function controlDesign(screens: number, h: DesignHelpers): ControlDesign {
  const fields = h.controls(h);
  const heights = fields
    .map((c) => Element.prototype.getBoundingClientRect.call(c).height * h.zoom())
    .sort((a, b) => a - b);
  const actions = h
    .every('a[href], button, [role="button"], input[type="submit"], input[type="button"]', h)
    .filter((a) => h.isShown(a) && h.areaOnScreen(a, screens) > 0);
  return {
    controlHeight: heights[Math.floor(heights.length / 2)] ?? null,
    plainControls: h.part(fields.filter(h.isPlainControl), fields),
    mainActions: actions.length === 0 ? null : actions.filter((a) => h.standsOut(a, h)).length,
  };
}

/** Elements and attributes HTML declares obsolete, and how much of the first screen a table lays out. */
export function markupDesign(h: DesignHelpers): MarkupDesign {
  const obsolete = [
    'font, center, marquee, blink, big, strike, tt, basefont, nobr, spacer, bgsound, frame',
    '[bgcolor], body[background], body[text], body[link], hr[size], img[border], img[align]',
    'table[align], tr[align], td[align], p[align], div[align], h1[align], td[valign], tr[valign]',
    'table[cellpadding], table[cellspacing], td[width], td[height]',
  ].join(', ');
  const isData = (table: Element) =>
    table.querySelector(':scope > thead, :scope > caption, :scope > tbody > tr > th') !== null &&
    table.querySelector('table, form, input') === null;
  const layouts = h.every('table', h).filter((t) => h.isShown(t) && !isData(t));
  return {
    obsoleteMarkup: h.every(obsolete, h).length,
    tableLayout: Math.min(1, Math.max(0, ...layouts.map((t) => h.areaOnScreen(t, 1)))),
  };
}

/**
 * What an element says, to find it on the page by eye: its text, an image's
 * description or file, a field's label. Never what someone typed in a field.
 */
export function saying(element: Element): string {
  const field = element as HTMLInputElement;
  const image = element as HTMLImageElement;
  const file = () => (image.currentSrc.startsWith('data:') ? '' : (image.currentSrc.split(/[?#]/)[0] ?? ''));
  const label = () =>
    field.labels?.[0]?.textContent ??
    element.getAttribute('aria-label') ??
    element.getAttribute('placeholder');
  const said = element.matches('img')
    ? image.alt || (file().split('/').pop() ?? '')
    : element.matches('input[type="submit"], input[type="button"], input[type="reset"]')
      ? field.value
      : element.matches('input, select, textarea')
        ? (label() ?? '')
        : element.textContent;
  const text = said.replace(/\s+/g, ' ').trim();
  // At a word's end, when it has one in reach; a file's name may be a single long word.
  return text.length <= 70 ? text : `${text.slice(0, 69).replace(/[\s,;:.]+\S*$/, '')}…`;
}

/** The first two elements that say something, each with words of its own. */
export function example(
  fact: DesignExample['fact'],
  elements: readonly Element[],
  h: DesignHelpers,
): DesignExample[] {
  const texts = new Set<string>();
  for (const element of elements) {
    const text = h.saying(element);
    // Two letters point at nothing.
    if (text.length >= 3) texts.add(text);
    if (texts.size === 2) break;
  }
  return [...texts].map((text) => ({ fact, text }));
}

/** Elements that show what the facts count, for the report to name: the clearest of each. */
export function examples(blocks: readonly TextBlock[], h: DesignHelpers): DesignExample[] {
  const size = (el: Element) => {
    const { width, height } = Element.prototype.getBoundingClientRect.call(el);
    return width * height;
  };
  const largest = (elements: readonly Element[]) => elements.toSorted((a, b) => size(b) - size(a));
  const longest = blocks.toSorted((a, b) => b.chars - a.chars);
  const texts = (of: (b: TextBlock) => boolean) => longest.filter(of).map((b) => b.element);
  const fields = h.controls(h);
  const height = (el: Element) => Element.prototype.getBoundingClientRect.call(el).height;
  return [
    ...h.example(
      'crowdedText',
      h.crowdedPairs(blocks, h).map(([a]) => a.element),
      h,
    ),
    // A short title may well be centered.
    ...h.example(
      'centeredText',
      texts((b) => b.chars >= 30 && /center|justify/.test(b.align)),
      h,
    ),
    ...h.example('longLines', texts(h.isLong), h),
    ...h.example('defaultLinks', texts(h.isBrowserLink), h),
    ...h.example(
      'faintText',
      texts((b) => b.bottom <= window.innerHeight && h.isFaint(b, h)),
      h,
    ),
    ...h.example('smallText', texts(h.isSmall), h),
    ...h.example(
      'controlHeight',
      fields.toSorted((a, b) => height(a) - height(b)),
      h,
    ),
    ...h.example('plainControls', largest(fields.filter(h.isPlainControl)), h),
    ...h.example('blurredImages', largest(h.images(h).filter(h.isBlurred)), h),
    ...h.example('stretchedImages', largest(h.images(h).filter(h.isStretched)), h),
  ];
}

/** The page's design facts that its elements tell. */
export function readDesign(limits: DesignLimits, h: DesignHelpers): Omit<DesignFacts, 'contours'> {
  const blocks = h.textBlocks(limits, h);
  const seen = blocks.filter(
    (b) => b.bottom > 0 && b.right > 0 && b.top < window.innerHeight * limits.screens,
  );
  const shown = h
    .every(':not(html, body)', h)
    .slice(0, limits.elements)
    .filter((el) => h.areaOnScreen(el, limits.screens) > 0 && h.isShown(el));
  return {
    ...h.textDesign(blocks, h),
    ...h.orderDesign(seen, limits.screens, h),
    ...h.colorDesign(blocks, seen, shown, h),
    ...h.pictureDesign(shown, h),
    ...h.controlDesign(limits.screens, h),
    ...h.markupDesign(h),
    examples: h.examples(seen, h),
  };
}

export const DESIGN_HELPERS: DesignHelpers = {
  ...LAYOUT_HELPERS,
  roots,
  every,
  zoom,
  textBlock,
  textBlocks,
  share,
  common,
  part,
  areaOnScreen,
  rgba,
  luminance,
  contrast,
  hueOf,
  behind,
  groundOf,
  isFaint,
  isSmall,
  isUnset,
  isLong,
  isBrowserLink,
  images,
  isBlurred,
  isStretched,
  controls,
  isPlainControl,
  standsOut,
  textDesign,
  crowdedPairs,
  adSpace,
  orderDesign,
  colorDesign,
  pictureDesign,
  controlDesign,
  markupDesign,
  saying,
  example,
  examples,
};
