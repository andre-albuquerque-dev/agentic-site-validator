/**
 * What a rendering bug and an error message look like in visible text
 * (visual-defect-detection): the patterns the capture looks for in the page,
 * and how the visual agent tells each kind. One list serves both, so the
 * capture never misses a text the analyzer would judge.
 */

export type TextDefectKind = 'unresolved' | 'template' | 'key' | 'mojibake' | 'replacement' | 'placeholder';

interface TextPattern {
  kind: TextDefectKind | 'error';
  pattern: RegExp;
}

/** A hostname or a file name, which looks like a message key: `www.example.com.br`, `app.config.js`. */
export const HOST_OR_FILE =
  /^[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|br|pt|es|mx|ar|io|dev|app|gov|edu|info|co|uk|us|de|fr|it|js|ts|json|html|css|txt|pdf|png|jpg|svg|md|xml|php)$/i;

/** The patterns, in the order a text is judged: the first that matches names its kind. */
export const TEXT_PATTERNS: readonly TextPattern[] = [
  // A value the code never resolved, as a whole word where a value goes: "Total: NaN", "Olá, undefined!".
  { kind: 'unresolved', pattern: /\[object [A-Z]\w*\]|\bNaN\b/ },
  {
    kind: 'unresolved',
    pattern: /(?:^|[:,=]\s*|[$€£]\s*|R\$\s*)(?:undefined|null)(?=\s*$|\s*[,.;:!?)])/,
  },
  { kind: 'template', pattern: /\{\{\s*[\w.$[\]'"-]+\s*\}\}|\$\{[\w.]+\}|\{\d\}|%[sd](?![\w])/ },
  // A message key shown in place of its text: home.hero.title, cart.empty_message.
  { kind: 'key', pattern: /^[a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*){1,5}$/ },
  // UTF-8 read as Windows-1252 or Latin-1: "SÃ£o Paulo" for São Paulo, "donâ€™t" for don’t, and Â before a no-break space.
  { kind: 'mojibake', pattern: /\u00C3[\u0080-\u00BF]|\u00E2\u20AC|\u00C2[\u00A0-\u00BF]/ },
  { kind: 'replacement', pattern: /\uFFFD/ },
  { kind: 'placeholder', pattern: /\blorem ipsum\b|^(?:TODO|TBD|FIXME)$/i },
  {
    kind: 'error',
    pattern: new RegExp(
      [
        'something went wrong',
        'an error (?:has )?occurred',
        'internal server error',
        'service unavailable',
        'bad gateway',
        'page not found',
        'failed to load',
        'error loading',
        'try again',
        'algo deu errado',
        'ocorreu um erro',
        'erro (?:ao|interno)',
        'falha ao carregar',
        'página não encontrada',
        'tente novamente',
        'algo salió mal',
        'se produjo un error',
        'ha ocurrido un error',
        'página no encontrada',
        'int[eé]ntalo de nuevo',
        'intente(?:lo)? de nuevo',
        'no se pudo cargar',
        '\\berro[rs]?\\s*:?\\s*\\d{3}\\b',
        '\\b\\d{3}\\s*[-–:]?\\s*(?:error|erro|not found|internal)',
        '^(?:error|erro|oops!?|ops!?)$',
      ].join('|'),
      'i',
    ),
  },
];

/** One expression that matches any text one of the patterns would: the capture's filter. */
export const TEXT_FILTER = {
  source: TEXT_PATTERNS.map(({ pattern }) => `(?:${pattern.source})`).join('|'),
  flags: 'i',
};

/** What the markup names as a price: schema.org's `price`, or a class or data attribute with the word in English, Portuguese or Spanish. */
export const PRICE_SELECTOR =
  '[itemprop="price"], [class*="price" i], [class*="preco" i], [class*="preço" i], [class*="precio" i], [data-price]';
/** A currency, by symbol or ISO 4217 code. */
export const CURRENCY = /[$€£¥₹]|R\$|\b(?:BRL|USD|EUR|GBP|MXN|ARS|CLP|COP|PEN|UYU)\b/;
/** A value that failed to render where an amount goes. */
export const UNRENDERED = /NaN|undefined|\bnull\b|\[object/;
/** What a price shows: a digit, a currency, or a value that failed to render. */
export const PRICE_VALUE = new RegExp(`\\d|${UNRENDERED.source}|${CURRENCY.source}`);
/**
 * A floating-point tail, as 19.990000000000002: four decimals or more. Read
 * in the page, since redaction takes a run of digits that long for a card
 * number.
 */
export const FLOAT_TAIL = /[.,]\d{4,}/;
/** One amount: digits with their thousands and decimal separators, a no-break space among them. */
export const PRICE_AMOUNT = /\d(?:[\d.,\u00A0\u202F]*\d)?/;

/**
 * A price's amount as a number: the last separator is the decimal one unless
 * three digits follow it, as in 1.299 or 1,299, where it groups thousands.
 */
export function amountOf(text: string): number | undefined {
  const digits = PRICE_AMOUNT.exec(text)?.[0].replace(/[\u00A0\u202F]/g, '');
  if (digits === undefined) return undefined;
  const last = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  if (last < 0) return Number(digits);
  const whole = digits.slice(0, last).replace(/[.,]/g, '');
  const fraction = digits.slice(last + 1);
  return fraction.length === 3 ? Number(whole + fraction) : Number(`${whole}.${fraction}`);
}

/** The rendering bug a visible text shows, if any. */
export function textDefectOf(text: string): TextDefectKind | undefined {
  for (const { kind, pattern } of TEXT_PATTERNS) {
    if (kind === 'error' || !pattern.test(text)) continue;
    if (kind === 'key' && !looksLikeKey(text)) continue;
    return kind;
  }
  return undefined;
}

/** Whether a visible text is an error message. */
export function isErrorText(text: string): boolean {
  return TEXT_PATTERNS.some(({ kind, pattern }) => kind === 'error' && pattern.test(text));
}

/**
 * A dotted text is a key when it is not a hostname or a file name and is
 * shaped like one: three parts or more, or a part in snake_case or camelCase.
 */
function looksLikeKey(text: string): boolean {
  if (HOST_OR_FILE.test(text)) return false;
  return text.split('.').length >= 3 || /_|[a-z][A-Z]/.test(text);
}
