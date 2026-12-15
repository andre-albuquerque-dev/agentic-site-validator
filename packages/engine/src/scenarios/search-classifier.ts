/**
 * Where a scenario may type, and what (ADR-0011): only in a field classified as
 * search, and only a word from the page or a word built to match nothing.
 * Vetoes win over every signal. Pure, so every rule is tested without a
 * browser; the executor reads the facts from the field right before typing.
 */

/** What the executor reads from a field before it may type in it. */
export interface FieldFacts {
  /** Lower-case tag name. */
  tag: string;
  /** The `type` attribute, lower case; `text` when absent. */
  type: string;
  role?: string | undefined;
  /** Inside a `role="search"` landmark or a `search` element. */
  inSearchLandmark: boolean;
  enterKeyHint?: string | undefined;
  name?: string | undefined;
  id?: string | undefined;
  placeholder?: string | undefined;
  /** The accessible name. */
  label?: string | undefined;
  formAction?: string | undefined;
  autocomplete?: string | undefined;
  formHasPassword: boolean;
  /** Other visible text fields in the same form. */
  formOtherTextFields: number;
  crossOriginFrame: boolean;
  disabled: boolean;
  readOnly: boolean;
}

export type SearchDecision = { search: true; signals: string[] } | { search: false; reason: string };

const SEARCH_WORD = /search|busca|buscar|busqueda|pesquisa|pesquisar|procurar/;
const SEARCH_NAMES = new Set(['q', 's', 'query', 'search']);

const fold = (text: string | undefined): string =>
  (text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Autofill tokens that name no personal data: `on`, `off` and section names.
 * Every other token of the HTML autofill list, such as `email`, `tel` or
 * `cc-number`, describes the person filling the field.
 */
const isNeutralToken = (token: string): boolean =>
  token === 'on' || token === 'off' || token.startsWith('section-');

function veto(field: FieldFacts): string | undefined {
  if (field.tag !== 'input') return 'not a text input';
  if (field.type !== 'text' && field.type !== 'search') return `an input of type ${field.type}`;
  const personal = fold(field.autocomplete)
    .split(/\s+/)
    .filter(Boolean)
    .find((t) => !isNeutralToken(t));
  if (personal) return `autocomplete "${personal}" asks for personal data`;
  if (field.formHasPassword) return 'its form has a password field';
  if (field.formOtherTextFields > 0) return 'its form has another visible text field';
  if (field.crossOriginFrame) return 'inside a cross-origin frame';
  if (field.disabled) return 'disabled';
  if (field.readOnly) return 'read-only';
  return undefined;
}

function strongSignals(field: FieldFacts): string[] {
  return [
    field.type === 'search' ? 'type="search"' : '',
    field.role === 'searchbox' ? 'role="searchbox"' : '',
    field.inSearchLandmark ? 'inside a search landmark' : '',
    fold(field.enterKeyHint) === 'search' ? 'enterkeyhint="search"' : '',
  ].filter(Boolean);
}

/** Weak signals, one per source: each attribute that names search, and a conventional name. */
function weakSignals(field: FieldFacts): string[] {
  const sources: [string, string | undefined][] = [
    ['accessible name', field.label],
    ['placeholder', field.placeholder],
    ['name', field.name],
    ['id', field.id],
    ['form action', field.formAction],
  ];
  const signals = sources.flatMap(([source, value]) => {
    const text = fold(value);
    if (source === 'name' && SEARCH_NAMES.has(text)) return [`name "${text}"`];
    return SEARCH_WORD.test(text) ? [`${source} mentions search`] : [];
  });
  return signals;
}

/** Whether a scenario may type in the field, and why. */
export function classifySearchField(field: FieldFacts): SearchDecision {
  const reason = veto(field);
  if (reason) return { search: false, reason };
  const strong = strongSignals(field);
  if (strong.length > 0) return { search: true, signals: strong };
  const weak = weakSignals(field);
  if (weak.length >= 2) return { search: true, signals: weak };
  return {
    search: false,
    reason: weak.length === 1 ? `one weak signal only: ${weak[0] ?? ''}` : 'no search signal',
  };
}

/** The term built to match nothing: letters only, to reach the empty state. */
export const NO_MATCH_TERM = 'qzxwvjkhq';

const NEUTRAL: Readonly<Record<string, string>> = { pt: 'ajuda', es: 'ayuda' };
const WORD = /^\p{L}{3,20}$/u;

/** A typed term must be a single word of 3 to 20 letters, in lower case: never digits, markup or payloads. */
export const isSafeTerm = (term: string): boolean => WORD.test(term) && term === term.toLowerCase();

/**
 * The two terms for a page: a word from its navigation labels, or a neutral word
 * in its language, and the term that matches nothing.
 */
export function searchTerms(labels: readonly string[], language: string | undefined): [string, string] {
  for (const label of labels) {
    const word = label
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .find((w) => WORD.test(w));
    if (word) return [word, NO_MATCH_TERM];
  }
  return [NEUTRAL[language?.slice(0, 2) ?? ''] ?? 'help', NO_MATCH_TERM];
}
