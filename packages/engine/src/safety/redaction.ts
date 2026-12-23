/**
 * Redaction of personal data and secrets (ADR-0005, ADR-0013). Everything is
 * redacted before it is stored, logged or sent to Claude. When in doubt, a
 * value is masked: a harmless number hidden by mistake costs less than a
 * leaked CPF. Counts by type feed the report's privacy section.
 */
import { isIP } from 'node:net';

export type RedactionType =
  | 'email'
  | 'cpf'
  | 'cnpj'
  | 'phone'
  | 'card'
  | 'jwt'
  | 'api-key'
  | 'bearer-token'
  | 'credential-header'
  | 'url-credentials'
  | 'url-param'
  | 'ip';

export const mask = (type: RedactionType): string => `[REDACTED:${type}]`;

/** Secrets with well-known formats. Checked before anything else. */
const SECRET_PATTERNS: readonly (readonly [RedactionType, RegExp])[] = [
  ['jwt', /\beyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/g],
  ['api-key', /\bsk-ant-[\w-]{20,}/g],
  ['api-key', /\bsk-(?:proj-)?[\w-]{20,}/g],
  ['api-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['api-key', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g],
  ['api-key', /\bgithub_pat_\w{22,}/g],
  ['api-key', /\bglpat-[\w-]{20,}/g],
  ['api-key', /\bxox[abposr]-[\w-]{10,}/g],
  ['api-key', /\bAIza[\w-]{35}/g],
  ['api-key', /\b[spr]k_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['api-key', /\bnpm_[A-Za-z0-9]{36}\b/g],
  // The scheme stays visible. The gap is bounded: unbounded, a long run of spaces was read again from each one.
  ['bearer-token', /(?<=\b(?:Bearer|Basic)\s{1,16})[\w~+/.=-]{8,}/gi],
];

/**
 * The local part and the domain are bounded by their maximum lengths (RFC 5321,
 * section 4.5.3.1). Unbounded, every position of a long run of letters or
 * digits, such as a base64 data URL, rescanned the whole run: 100,000
 * characters took 10 s instead of 30 ms. A longer run before an `@` still has
 * its last 64 characters and the domain masked.
 */
const EMAIL = /[\w.%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}/g;
const CNPJ_FORMATTED = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
const CPF_FORMATTED = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
/** Runs of digits, optionally grouped by spaces or hyphens, as in card numbers. */
const DIGIT_RUN = /\b\d(?:[ -]?\d){10,18}\b/g;
/** Phone numbers with some formatting: a country code, an area code in parentheses, or separators. */
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,3}\)\s?|\b\d{2,3}[\s.-])\d{4,5}[\s.-]\d{4}\b/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
/**
 * Not inside a word: `::E` in `net::ERR_ABORTED` and `d::c` in `std::cout`
 * are valid addresses on their own, and masking them would garble the
 * browser's error codes and the page's messages.
 */
const IPV6_CANDIDATE =
  /(?<![0-9A-Za-z:])[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7}(?::\d{1,3}(?:\.\d{1,3}){3})?(?![0-9A-Za-z:])/g;
/** Up to the ellipsis of a text cut inside its URL: parsed as part of it, it would come back percent-encoded. */
const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>`…]+/g;

const list = (words: string): string[] => words.trim().split(/\s+/);

const CREDENTIAL_HEADERS = new Set(
  list(
    'authorization proxy-authorization cookie set-cookie x-api-key x-auth-token x-csrf-token x-xsrf-token',
  ),
);

/** Parameter names whose value is masked: credentials, then personal data. */
const SENSITIVE_WORDS = new Set([
  ...list('token key apikey secret password passwd pwd pass session sid code signature sig auth'),
  ...list('credential credentials otp jwt'),
  ...list('email mail cpf cnpj phone tel mobile name nome user username login'),
  ...list('address endereco birth dob nascimento'),
]);
const SENSITIVE_SUBSTRINGS = list('token secret password passwd session signature apikey auth');

/** Splits `accessToken`, `access_token` or `X-Amz-Signature` into lower-case words. */
function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function isSensitiveName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    words(name).some((w) => SENSITIVE_WORDS.has(w)) || SENSITIVE_SUBSTRINGS.some((s) => lower.includes(s))
  );
}

const digitsOf = (text: string): number[] => (text.match(/\d/g) ?? []).map(Number);

function luhn(digits: number[]): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits[digits.length - 1 - i] ?? 0;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function checkDigit(digits: number[], weights: number[]): number {
  const sum = weights.reduce((acc, w, i) => acc + w * (digits[i] ?? 0), 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function isValidCpf(digits: number[]): boolean {
  if (digits.length !== 11 || digits.every((d) => d === digits[0])) return false;
  return (
    checkDigit(digits, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[9] &&
    checkDigit(digits, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[10]
  );
}

export function isValidCnpj(digits: number[]): boolean {
  if (digits.length !== 14 || digits.every((d) => d === digits[0])) return false;
  return (
    checkDigit(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[12] &&
    checkDigit(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === digits[13]
  );
}

/** Masks a run of digits that is a valid CNPJ, CPF or card number, and keeps any other. */
function classifyDigitRun(run: string): RedactionType | undefined {
  const digits = digitsOf(run);
  const plain = /^\d+$/.test(run);
  if (plain && isValidCnpj(digits)) return 'cnpj';
  if (plain && isValidCpf(digits)) return 'cpf';
  if (digits.length >= 13 && luhn(digits)) return 'card';
  return undefined;
}

/** A pattern, and what a match is masked as; `undefined` keeps the match. */
interface TextRule {
  readonly pattern: RegExp;
  readonly classify: (match: string) => RedactionType | undefined;
}

const always = (type: RedactionType) => (): RedactionType => type;

/** Applied in order: secrets first, then personal data, then IP addresses. */
const TEXT_RULES: readonly TextRule[] = [
  ...SECRET_PATTERNS.map(([type, pattern]) => ({ pattern, classify: always(type) })),
  { pattern: EMAIL, classify: always('email') },
  { pattern: CNPJ_FORMATTED, classify: always('cnpj') },
  { pattern: CPF_FORMATTED, classify: always('cpf') },
  { pattern: DIGIT_RUN, classify: classifyDigitRun },
  { pattern: PHONE, classify: always('phone') },
  { pattern: IPV4, classify: (ip) => (isIP(ip) === 4 ? 'ip' : undefined) },
  { pattern: IPV6_CANDIDATE, classify: (ip) => (isIP(ip) === 6 ? 'ip' : undefined) },
];

export class Redactor {
  readonly #counts = new Map<RedactionType, number>();

  #hit(type: RedactionType): string {
    this.#counts.set(type, (this.#counts.get(type) ?? 0) + 1);
    return mask(type);
  }

  /** Redaction counts by type, for the report's privacy section. Counts only, never values. */
  summary(): Record<string, number> {
    return Object.fromEntries([...this.#counts].sort(([a], [b]) => a.localeCompare(b)));
  }

  /** Redacts free text: URLs inside it, then every rule in TEXT_RULES. */
  text(input: string): string {
    let out = input.replace(URL_IN_TEXT, (url) => this.url(url));
    for (const { pattern, classify } of TEXT_RULES) {
      out = out.replace(pattern, (match) => {
        const type = classify(match);
        return type ? this.#hit(type) : match;
      });
    }
    return out;
  }

  /**
   * Redacts a URL: credentials in it, and the values of query and fragment
   * parameters with sensitive names. The rest of the URL keeps its form.
   */
  url(input: string): string {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return input;
    }
    if (url.username || url.password) {
      url.username = '';
      url.password = '';
      this.#hit('url-credentials');
    }
    const params = (part: string): string =>
      part
        .split('&')
        .map((pair) => {
          const eq = pair.indexOf('=');
          if (eq < 0) return pair;
          const name = pair.slice(0, eq);
          return isSensitiveName(decodeURIComponentSafe(name)) ? `${name}=${this.#hit('url-param')}` : pair;
        })
        .join('&');
    const search = url.search ? `?${params(url.search.slice(1))}` : '';
    const hash = url.hash.includes('=') ? `#${params(url.hash.slice(1))}` : url.hash;
    url.search = '';
    url.hash = '';
    const base = url.href.endsWith('#') ? url.href.slice(0, -1) : url.href;
    return `${base}${search}${hash}`;
  }

  /** Masks credential headers entirely and redacts the values of the others. */
  headers(input: Readonly<Record<string, string>>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(input).map(([name, value]) => {
        const lower = name.toLowerCase();
        if (CREDENTIAL_HEADERS.has(lower) || isSensitiveName(lower.replace(/^x-/, ''))) {
          return [name, this.#hit('credential-header')];
        }
        return [name, this.text(value)];
      }),
    );
  }

  /**
   * Redacts every string inside a value; objects named `headers` are redacted
   * as headers. A part held in several places is redacted once and stays
   * shared: the states of a live session hold the same capture dozens of times,
   * and a copy for each once took this process past its memory ceiling.
   */
  deep<T>(value: T): T {
    return this.#deep(value, new Map()) as T;
  }

  #deep(value: unknown, done: Map<object, unknown>, key?: string): unknown {
    if (typeof value === 'string') return this.text(value);
    if (value === null || typeof value !== 'object') return value;
    if (key === 'headers' && Object.values(value).every((v) => typeof v === 'string')) {
      return this.headers(value as Record<string, string>);
    }
    const known = done.get(value);
    if (known !== undefined) return known;
    const redacted: unknown = Array.isArray(value)
      ? value.map((item) => this.#deep(item, done))
      : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.#deep(v, done, k)]));
    done.set(value, redacted);
    return redacted;
  }
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
