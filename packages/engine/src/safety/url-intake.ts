/**
 * URL intake (ADR-0010): turns what the user typed into a URL the tool may
 * open, and checks every address it resolves to, on the first request and on
 * every redirect.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { checkAddress } from './public-address.ts';

export type IntakeErrorCode =
  | 'empty'
  | 'invalid'
  | 'unsupported-scheme'
  | 'credentials'
  | 'unresolvable'
  | 'not-public'
  | 'too-many-redirects';

export class IntakeError extends Error {
  readonly code: IntakeErrorCode;
  constructor(code: IntakeErrorCode, message: string) {
    super(message);
    this.name = 'IntakeError';
    this.code = code;
  }
}

export interface Target {
  /** The URL to try first. */
  url: URL;
  /** Tried once if `url` fails to connect: only when the user typed no scheme. */
  fallback?: URL;
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

function parseUrl(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new IntakeError('invalid', `"${text}" is not a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new IntakeError('unsupported-scheme', `only http and https are supported, not ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new IntakeError('credentials', 'URLs with a user name or password are refused');
  }
  if (!url.hostname) throw new IntakeError('invalid', `"${text}" has no host`);
  return url;
}

/**
 * Parses a full URL or a bare domain. Internationalized domain names are
 * converted to their ASCII form by the WHATWG URL parser.
 */
export function parseTarget(input: string): Target {
  const text = input.trim();
  if (!text) throw new IntakeError('empty', 'enter a URL or a domain');
  if (HAS_SCHEME.test(text)) return { url: parseUrl(text) };
  const url = parseUrl(`https://${text}`);
  const fallback = new URL(url);
  fallback.protocol = 'http:';
  return { url, fallback };
}

export type Lookup = (hostname: string) => Promise<string[]>;

const systemLookup: Lookup = async (hostname) =>
  (await dnsLookup(hostname, { all: true, order: 'verbatim' })).map((entry) => entry.address);

export interface HostCheckOptions {
  /** Explicit opt-in to test the user's own local server. */
  allowLocal?: boolean;
  lookup?: Lookup;
}

/** Resolves the URL's host and requires every address to be public. Returns the addresses. */
export async function ensurePublicHost(url: URL, options: HostCheckOptions = {}): Promise<string[]> {
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  let addresses: string[];
  if (isIP(host) !== 0) {
    addresses = [host];
  } else {
    try {
      addresses = await (options.lookup ?? systemLookup)(host);
    } catch {
      throw new IntakeError('unresolvable', `${host} could not be resolved`);
    }
    if (addresses.length === 0) throw new IntakeError('unresolvable', `${host} has no addresses`);
  }
  if (options.allowLocal) return addresses;
  for (const address of addresses) {
    const verdict = checkAddress(address);
    if (!verdict.public) {
      throw new IntakeError('not-public', `${host} is not a public website: ${verdict.reason}`);
    }
  }
  return addresses;
}

export const MAX_REDIRECTS = 10;

/** Repeats the intake checks on every redirect of one navigation, up to a limit. */
export class RedirectGuard {
  #redirects = 0;
  readonly #options: HostCheckOptions;
  readonly #max: number;

  constructor(options: HostCheckOptions = {}, maxRedirects = MAX_REDIRECTS) {
    this.#options = options;
    this.#max = maxRedirects;
  }

  get redirects(): number {
    return this.#redirects;
  }

  /** Call for each redirect target, before following it. */
  async follow(location: string): Promise<URL> {
    this.#redirects++;
    if (this.#redirects > this.#max) {
      throw new IntakeError('too-many-redirects', `more than ${this.#max} redirects`);
    }
    const url = parseUrl(location);
    await ensurePublicHost(url, this.#options);
    return url;
  }
}
