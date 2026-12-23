/**
 * What the interactive scenarios read inside the page (stage 6c): the
 * carousels, tabs, accordions, dialogs and menu toggle a scenario may open,
 * and what each shows once open. Probes only read: every click goes through
 * the safe action executor, which classifies the element again right before
 * it acts (ADR-0009). Each probe gets the capture's helpers
 * (in-page-visual.ts) and is self-contained, like the layout's.
 */
import type { VisualHelpers } from './in-page-visual.ts';

/** A control a scenario may click, with the element it opens. */
export interface Opener {
  /** Its short selector, as a finding shows it. */
  selector: string;
  /** Its path (`pathOf`), to act on it. */
  control: string;
  /** The path of the element the control opens or shows, when the markup says which. */
  opens?: string;
  /** The control's accessible name, or its text. */
  name: string;
}

export interface CarouselFacts {
  /** Its short selector, as a finding shows it. */
  selector: string;
  /** Its path, to read it again. */
  path: string;
  /** The path of the control that shows the next slide, if the carousel has one. */
  next?: string;
}

/** What an opened panel or dialog holds. */
export interface ContentFacts {
  shown: boolean;
  /** Characters of visible text. */
  chars: number;
  /** Images, videos and canvases it shows. */
  media: number;
}

export interface DialogFacts extends ContentFacts {
  selector: string;
  /** Its path, to tell it from another dialog. */
  path: string;
  /** How far its box passes the viewport, in CSS px; 0 when it fits. */
  outsidePx: number;
  /** Fixed, or in the top layer: scrolling cannot bring what passes the viewport into view. */
  fixed: boolean;
  /** The path of the control inside it whose name says it closes it. */
  close?: string;
}

/** Carousels, outermost first: an element named as a carousel inside another is a part of it. */
export function findCarousels(
  { selector, next, max }: { selector: string; next: string; max: number },
  h: VisualHelpers,
): CarouselFacts[] {
  const nextName = new RegExp(next, 'iu');
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? (el instanceof HTMLElement ? el.innerText : ''))
      .replace(/\s+/g, ' ')
      .trim();
  return [...document.querySelectorAll(selector)]
    .filter((el) => h.isShown(el) && !el.parentElement?.closest(selector))
    .slice(0, max)
    .map((el) => {
      const control = [...el.querySelectorAll('button, [role="button"]')].find(
        (b) => h.isShown(b) && nextName.test(nameOf(b)),
      );
      return {
        selector: h.selectorOf(el),
        path: h.pathOf(el),
        ...(control ? { next: h.pathOf(control) } : {}),
      };
    });
}

/** What a carousel shows now: the sources of its images in view and its text in view, to tell one slide from the next. */
export function carouselShows({ path }: { path: string }, h: VisualHelpers): string {
  const root = document.querySelector(path);
  if (!root) return '';
  const inView = (el: Element) => h.isShown(el) && !h.offscreen(el);
  const images = [...root.querySelectorAll('img')].filter(inView).map((i) => i.currentSrc || i.src);
  const texts = [...root.querySelectorAll('*')]
    .filter((el) => el.children.length === 0 && inView(el))
    .map((el) => el.textContent.trim())
    .filter(Boolean);
  return [...images, ...texts].join('\n').slice(0, 2_000);
}

/** The tabs of every tab list, with the panel each controls. */
export function findTabs({ max }: { max: number }, h: VisualHelpers): Opener[] {
  return [...document.querySelectorAll('[role="tablist"] [role="tab"]')]
    .filter((tab) => h.isShown(tab))
    .slice(0, max)
    .map((tab) => {
      const id = tab.getAttribute('aria-controls');
      const panel = id ? document.getElementById(id) : null;
      const name = (tab.getAttribute('aria-label') ?? (tab as HTMLElement).innerText)
        .replace(/\s+/g, ' ')
        .trim();
      return {
        selector: h.selectorOf(tab),
        control: h.pathOf(tab),
        ...(panel ? { opens: h.pathOf(panel) } : {}),
        name,
      };
    });
}

/**
 * Closed accordion sections: a `details` element's summary, or a button that
 * says it expands the element it controls. Navigation toggles are left to the
 * responsive agent, and menus and dialogs to their own scenarios.
 */
export function findAccordions({ max }: { max: number }, h: VisualHelpers): Opener[] {
  const nameOf = (el: Element) =>
    (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText).replace(/\s+/g, ' ').trim();
  const opener = (control: Element, opens: Element): Opener => ({
    selector: h.selectorOf(control),
    control: h.pathOf(control),
    opens: h.pathOf(opens),
    name: nameOf(control),
  });
  const summaries = [...document.querySelectorAll('details:not([open]) > summary')]
    .filter((s) => h.isShown(s))
    .map((s) => opener(s, s.parentElement ?? s));
  const buttons = [...document.querySelectorAll('[aria-expanded="false"][aria-controls]')]
    .filter(
      (b) =>
        h.isShown(b) &&
        b.getAttribute('role') !== 'tab' &&
        !b.hasAttribute('aria-haspopup') &&
        !b.closest('nav, [role="navigation"], header'),
    )
    .flatMap((b) => {
      const panel = document.getElementById(b.getAttribute('aria-controls') ?? '');
      return panel ? [opener(b, panel)] : [];
    });
  return [...summaries, ...buttons].slice(0, max);
}

/** What an opened panel holds: whether it shows, and its visible text and media. */
export function contentOf({ path }: { path: string }, h: VisualHelpers): ContentFacts {
  const el = document.querySelector(path);
  if (!el) return { shown: false, chars: 0, media: 0 };
  // A details element's content is what follows its summary.
  const parts =
    el instanceof HTMLDetailsElement ? [...el.children].filter((c) => c.tagName !== 'SUMMARY') : [el];
  // An empty panel has no height: what decides is whether it is hidden.
  const shown =
    el instanceof HTMLDetailsElement
      ? el.open
      : el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const visible = parts.filter((p) => h.isShown(p));
  const chars = visible.reduce((n, p) => n + (p as HTMLElement).innerText.replace(/\s+/g, '').length, 0);
  const media = visible.reduce(
    (n, p) =>
      n +
      (p.matches('img, video, canvas, svg') ? 1 : 0) +
      [...p.querySelectorAll('img, video, canvas, svg')].filter((m) => h.isShown(m)).length,
    0,
  );
  return { shown, chars, media };
}

/** Controls that say they open a dialog, by `aria-haspopup` or by controlling one. */
export function findDialogOpeners({ max }: { max: number }, h: VisualHelpers): Opener[] {
  const isDialog = (el: Element | null) =>
    el?.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]') ?? false;
  return [...document.querySelectorAll('[aria-haspopup="dialog"], [aria-controls]')]
    .filter((el) => h.isShown(el) && !el.closest('dialog, [role="dialog"], [role="alertdialog"]'))
    .filter(
      (el) =>
        el.getAttribute('aria-haspopup') === 'dialog' ||
        isDialog(document.getElementById(el.getAttribute('aria-controls') ?? '')),
    )
    .slice(0, max)
    .map((el) => ({
      selector: h.selectorOf(el),
      control: h.pathOf(el),
      name: (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText).replace(/\s+/g, ' ').trim(),
    }));
}

/** The dialog showing now, the last one opened when several are; null when none shows. */
export function openDialog({ close }: { close: string }, h: VisualHelpers): DialogFacts | null {
  const closeName = new RegExp(close, 'iu');
  const dialogs = [
    ...document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
  ].filter((d) => h.isShown(d));
  const dialog = dialogs.at(-1);
  if (!dialog) return null;
  const box = Element.prototype.getBoundingClientRect.call(dialog);
  const { clientWidth, clientHeight } = document.documentElement;
  const outsidePx = Math.max(0, -box.left, -box.top, box.right - clientWidth, box.bottom - clientHeight);
  let modal = false;
  try {
    modal = dialog.matches(':modal');
  } catch {
    // An engine without :modal: position alone decides.
  }
  const control = [...dialog.querySelectorAll('button, [role="button"]')].find((b) => {
    const name = (b.getAttribute('aria-label') ?? (b as HTMLElement).innerText).replace(/\s+/g, ' ').trim();
    return h.isShown(b) && closeName.test(name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
  });
  const text = (dialog as HTMLElement).innerText.replace(/\s+/g, '');
  return {
    selector: h.selectorOf(dialog),
    path: h.pathOf(dialog),
    shown: true,
    chars: text.length,
    media: [...dialog.querySelectorAll('img, video, canvas, svg')].filter((m) => h.isShown(m)).length,
    outsidePx: Math.round(outsidePx),
    fixed: modal || getComputedStyle(dialog).position === 'fixed',
    ...(control ? { close: h.pathOf(control) } : {}),
  };
}

/**
 * The control that opens the navigation on a small screen: a button in the
 * header or the navigation that says whether it is expanded, or one that
 * controls an element holding the navigation's links.
 */
/**
 * The names of the controls a phone's own navigation shows: links, buttons and
 * tabs in a `nav`, a navigation landmark, the header or a tab bar. A mobile
 * site often navigates with a tab bar of `role="tab"` controls and no links
 * (YouTube's), so navigation parity matches a desktop destination by name too.
 */
export function navigationControls(max: number, h: VisualHelpers): string[] {
  const regions = 'nav, [role="navigation"], header, [role="banner"], [role="tablist"], [role="menubar"]';
  const controls = 'a[href], button, [role="tab"], [role="link"], [role="button"], [role="menuitem"]';
  const names = new Set<string>();
  for (const region of document.querySelectorAll(regions)) {
    for (const control of region.querySelectorAll(controls)) {
      if (!h.isShown(control)) continue;
      const name = (control.getAttribute('aria-label') ?? (control as HTMLElement).innerText)
        .replace(/\s+/g, ' ')
        .trim();
      if (name) names.add(name);
      if (names.size >= max) return [...names];
    }
  }
  return [...names];
}

export function findMenuToggle(_: null, h: VisualHelpers): Opener | null {
  const candidates = [
    ...document.querySelectorAll('button[aria-expanded], [role="button"][aria-expanded]'),
  ].filter((b) => h.isShown(b));
  const holdsLinks = (b: Element) => {
    const target = document.getElementById(b.getAttribute('aria-controls') ?? '');
    return target !== null && target.querySelector('a[href]') !== null;
  };
  const toggle =
    candidates.find((b) => b.closest('header, nav, [role="navigation"]') !== null) ??
    candidates.find(holdsLinks);
  if (!toggle) return null;
  const name = (toggle.getAttribute('aria-label') ?? (toggle as HTMLElement).innerText)
    .replace(/\s+/g, ' ')
    .trim();
  return { selector: h.selectorOf(toggle), control: h.pathOf(toggle), name };
}
