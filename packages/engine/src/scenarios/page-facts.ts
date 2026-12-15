/**
 * Reads, inside the page, the facts the classifiers judge. Each function runs
 * in the browser through `evaluate`, so it is self-contained: no imports and no
 * closures over this module. Helpers are local arrow functions for that reason.
 */
import type { ElementFacts } from './click-classifier.ts';
import type { FieldFacts } from './search-classifier.ts';

/** The facts of a clickable element; the name follows the AccName 1.2 source order. */
export function readElementFacts(el: Element): ElementFacts {
  const attr = (name: string): string | undefined => el.getAttribute(name) ?? undefined;
  const squash = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();
  const firstFilled = (...values: (string | undefined)[]) =>
    values.map(squash).find((value) => value !== '') ?? '';
  const idsText = (ids: string | undefined) =>
    squash(ids)
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
  const imageAlt = () => el.querySelector('img[alt]')?.getAttribute('alt') ?? undefined;
  const control = el as Partial<HTMLButtonElement>;
  const tag = el.tagName.toLowerCase();
  return {
    tag,
    role: attr('role'),
    type: attr('type')?.toLowerCase(),
    href: tag === 'a' ? attr('href') : undefined,
    download: el.hasAttribute('download'),
    inForm: (control.form ?? el.closest('form')) !== null,
    name: firstFilled(
      idsText(attr('aria-labelledby')),
      attr('aria-label'),
      el instanceof HTMLElement ? el.innerText : el.textContent,
      imageAlt(),
      attr('title'),
      attr('value'),
    ),
    expanded: attr('aria-expanded'),
    hasPopup: attr('aria-haspopup'),
    controls: el.hasAttribute('aria-controls'),
    isSummary: tag === 'summary' && el.parentElement?.tagName === 'DETAILS',
    inDialog: el.closest('dialog, [role="dialog"], [role="alertdialog"]') !== null,
    inCarousel:
      el.closest(
        '[aria-roledescription="carousel" i], [class*="carousel" i], [class*="swiper" i], [class*="slick" i], [class*="splide" i]',
      ) !== null,
    disabled: (control.disabled ?? false) || attr('aria-disabled') === 'true',
  };
}

/** The facts of a field for the search classifier (ADR-0011). */
export function readFieldFacts(el: Element): FieldFacts {
  const input = el as HTMLInputElement;
  const attr = (name: string): string | undefined => el.getAttribute(name) ?? undefined;
  const filled = (value: string) => (value.trim() === '' ? undefined : value.trim());
  const textLike =
    'input:not([type]), input[type="text" i], input[type="search" i], input[type="email" i], input[type="tel" i], input[type="url" i], input[type="number" i], textarea';
  const form = input.form ?? el.closest('form');
  const otherTextFields = (owner: Element) =>
    [...owner.querySelectorAll(textLike)].filter((f) => f !== el && f.getClientRects().length > 0).length;
  const crossOriginFrame = (): boolean => {
    try {
      // Reading a cross-origin top window's location throws.
      return window.top !== window && window.top?.location.href === undefined;
    } catch {
      return true;
    }
  };
  const labels = [...(input.labels ?? [])].map((l) => l.textContent).join(' ');
  return {
    tag: el.tagName.toLowerCase(),
    type: (attr('type') ?? 'text').toLowerCase(),
    role: attr('role'),
    inSearchLandmark: el.closest('[role="search"], search') !== null,
    enterKeyHint: attr('enterkeyhint'),
    name: attr('name'),
    id: attr('id'),
    placeholder: attr('placeholder'),
    label: filled(attr('aria-label') ?? labels),
    formAction: form?.getAttribute('action') ?? undefined,
    autocomplete: attr('autocomplete'),
    formHasPassword: form?.querySelector('input[type="password" i]') != null,
    formOtherTextFields: form ? otherTextFields(form) : 0,
    crossOriginFrame: crossOriginFrame(),
    disabled: input.disabled,
    readOnly: input.readOnly,
  };
}
