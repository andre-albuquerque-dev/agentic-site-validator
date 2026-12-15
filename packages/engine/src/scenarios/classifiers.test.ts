import { describe, expect, it } from 'vitest';
import { classifyClick, deniedWord, type ElementFacts } from './click-classifier.ts';
import {
  classifySearchField,
  isSafeTerm,
  NO_MATCH_TERM,
  searchTerms,
  type FieldFacts,
} from './search-classifier.ts';

const button = (facts: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: 'button',
  download: false,
  inForm: false,
  name: '',
  controls: false,
  isSummary: false,
  inDialog: false,
  inCarousel: false,
  disabled: false,
  ...facts,
});

describe('click classifier (ADR-0009, section 5)', () => {
  it.each<[string, Partial<ElementFacts>, string]>([
    ['a menu toggle', { name: 'Products', expanded: 'false', hasPopup: 'true' }, 'menu-toggle'],
    ['a disclosure', { name: 'More details', expanded: 'false', controls: true }, 'disclosure'],
    ['a details summary', { tag: 'summary', isSummary: true, name: 'Shipping' }, 'accordion'],
    ['a tab', { role: 'tab', name: 'Specifications' }, 'tab'],
    ['a fragment link acting as a tab', { tag: 'a', href: '#reviews', role: 'tab', name: 'Reviews' }, 'tab'],
    ['a dialog opener', { name: 'Size guide', hasPopup: 'dialog' }, 'dialog-open'],
    ['a dialog close button', { name: '×', inDialog: true }, 'dialog-close'],
    ['a carousel arrow', { name: 'Próximo slide', inCarousel: true }, 'carousel-control'],
  ])('allows %s', (_, facts, control) => {
    expect(classifyClick(button(facts))).toEqual({ allow: true, control });
  });

  it.each<[string, Partial<ElementFacts>, string]>([
    ['"Buy now"', { name: 'Buy now', expanded: 'false' }, 'its name matches the deny list ("buy")'],
    [
      '"Adicionar ao carrinho"',
      { name: 'Adicionar ao carrinho' },
      'its name matches the deny list ("adicionar")',
    ],
    [
      '"Excluir conta"',
      { name: 'Excluir conta', hasPopup: 'dialog' },
      'its name matches the deny list ("excluir")',
    ],
    [
      '"Aceptar todo" on a consent banner',
      { name: 'Aceptar todo' },
      'its name matches the deny list ("aceptar")',
    ],
    ['"Iniciar sesión"', { name: 'Iniciar sesión' }, 'its name matches the deny list ("iniciar sesion")'],
    ['a link to another page', { tag: 'a', href: '/checkout-help', name: 'Help' }, 'a link to another page'],
    ['a download link', { tag: 'a', href: '/report.pdf', download: true, name: 'Report' }, 'a download link'],
    ['a submit button', { type: 'submit', name: 'Go' }, 'a submit button'],
    ['a button inside a form', { name: 'Show password', expanded: 'false', inForm: true }, 'inside a form'],
    ['a disabled tab', { role: 'tab', name: 'Specs', disabled: true }, 'disabled'],
    ['a plain button', { name: 'Load more' }, 'not classified as a UI control'],
    ['a div', { tag: 'div', name: 'Promotions', expanded: 'false' }, 'not a button'],
  ])('refuses %s', (_, facts, reason) => {
    expect(classifyClick(button(facts))).toEqual({ allow: false, reason });
  });

  it('matches deny words as whole words, so Facebook is not "book"', () => {
    expect(deniedWord('Follow us on Facebook')).toBeUndefined();
    expect(deniedWord('Book a demo')).toBe('book');
  });
});

const field = (facts: Partial<FieldFacts> = {}): FieldFacts => ({
  tag: 'input',
  type: 'text',
  inSearchLandmark: false,
  formHasPassword: false,
  formOtherTextFields: 0,
  crossOriginFrame: false,
  disabled: false,
  readOnly: false,
  ...facts,
});

describe('search classifier (ADR-0011)', () => {
  it.each<[string, Partial<FieldFacts>, string[]]>([
    ['type="search"', { type: 'search' }, ['type="search"']],
    ['role="searchbox"', { role: 'searchbox' }, ['role="searchbox"']],
    ['a field in a search landmark', { inSearchLandmark: true }, ['inside a search landmark']],
    ['enterkeyhint="search"', { enterKeyHint: 'search' }, ['enterkeyhint="search"']],
    [
      'two weak signals',
      { name: 'q', placeholder: 'Buscar produtos' },
      ['placeholder mentions search', 'name "q"'],
    ],
  ])('classifies %s as search', (_, facts, signals) => {
    expect(classifySearchField(field(facts))).toEqual({ search: true, signals });
  });

  it.each<[string, Partial<FieldFacts>, string]>([
    [
      'an e-mail field, even typed search',
      { type: 'search', autocomplete: 'email' },
      'autocomplete "email" asks for personal data',
    ],
    ['a field of type email', { type: 'email', name: 'q' }, 'an input of type email'],
    ['a login form', { type: 'search', formHasPassword: true }, 'its form has a password field'],
    [
      'a form with another text field',
      { type: 'search', formOtherTextFields: 1 },
      'its form has another visible text field',
    ],
    ['a cross-origin frame', { type: 'search', crossOriginFrame: true }, 'inside a cross-origin frame'],
    ['a read-only field', { type: 'search', readOnly: true }, 'read-only'],
    ['a textarea', { tag: 'textarea', type: 'text', placeholder: 'Search' }, 'not a text input'],
    ['one weak signal', { placeholder: 'Search' }, 'one weak signal only: placeholder mentions search'],
    ['a field with no signal', { name: 'coupon' }, 'no search signal'],
  ])('refuses %s', (_, facts, reason) => {
    expect(classifySearchField(field(facts))).toEqual({ search: false, reason });
  });

  it('allows neutral autocomplete values', () => {
    expect(classifySearchField(field({ type: 'search', autocomplete: 'off' }))).toMatchObject({
      search: true,
    });
  });
});

describe('search terms (ADR-0011)', () => {
  it('takes one word from the navigation, and a term that matches nothing', () => {
    expect(searchTerms(['Início', 'Calçados femininos'], 'pt')).toEqual(['início', NO_MATCH_TERM]);
    expect(searchTerms(['10% OFF', 'TV'], 'pt')).toEqual(['off', NO_MATCH_TERM]);
  });

  it('falls back to a neutral word in the page language', () => {
    expect(searchTerms(['42', 'A'], 'pt-BR')[0]).toBe('ajuda');
    expect(searchTerms([], 'es')[0]).toBe('ayuda');
    expect(searchTerms([], undefined)[0]).toBe('help');
  });

  it('accepts only one lower-case word of 3 to 20 letters', () => {
    expect([NO_MATCH_TERM, 'ajuda', 'início'].every(isSafeTerm)).toBe(true);
    for (const unsafe of ['ab', 'drop table', '<script>', "' or 1=1", 'abc1', 'Help', 'a'.repeat(21)]) {
      expect(isSafeTerm(unsafe)).toBe(false);
    }
  });
});
