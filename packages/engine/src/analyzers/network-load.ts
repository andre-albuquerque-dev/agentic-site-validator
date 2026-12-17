/**
 * The network agent's analyzers over the requests of a page load
 * (docs/CHECKS.md, Network; skills network-triage and http-delivery). Each
 * reads a capture, never a live page, so it runs in a golden test or a worker
 * thread alike (ADR-0018).
 *
 * One defect is reported once:
 * - a 4xx or 5xx belongs to `network.no-failed-requests`; a request with no
 *   answer at all, to `network.requests-complete`;
 * - a request the browser blocked as mixed content belongs to
 *   `network.no-mixed-content`, and so do the browser's "Mixed Content"
 *   console messages, which the console agent leaves out;
 * - what the safety policy blocked, or the page cancelled itself, is no defect.
 */
import { requireCheck } from '../checks/catalog.ts';
import { hostOf, schemeOf, withoutQuery } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';
import type { CaptureData, CapturedRequest } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, note, obstructed, type Problem } from './conclude.ts';
import {
  distinct,
  documentRequest,
  kb,
  KEEP_ALL,
  partyOf,
  request,
  requestLine,
  type Leave,
} from './network-shared.ts';

const checks = {
  failed: requireCheck('network.no-failed-requests'),
  complete: requireCheck('network.requests-complete'),
  mixed: requireCheck('network.no-mixed-content'),
  compression: requireCheck('network.text-compression'),
  cache: requireCheck('network.cache-policy'),
  ttfb: requireCheck('network.ttfb'),
};

const describe = requestLine;

// ---------------------------------------------------------------- failed requests

/** What a status says, in the terms of network-triage. */
export function statusMeaning(status: number): { says: string; fix: string } {
  if (status === 404 || status === 410) {
    return {
      says: `The server says the resource does not exist (${String(status)}): a broken reference.`,
      fix: 'Fix the reference to this resource, or remove it.',
    };
  }
  if (status === 401 || status === 403) {
    return {
      says: `The server refused access (${String(status)}): an access rule, or bot protection.`,
      fix: 'Make the resource public, or stop requesting it on this page.',
    };
  }
  if (status === 429) {
    return {
      says: 'The server limited the rate of requests (429).',
      fix: 'Raise the rate limit for this resource, or request it less often.',
    };
  }
  if (status >= 500) {
    return {
      says: `The server failed while answering (${String(status)}).`,
      fix: "Fix the server error behind this request; the server's logs have its cause.",
    };
  }
  return {
    says: `The server answered with a client error (${String(status)}).`,
    fix: 'Fix the request the page makes, or remove it.',
  };
}

/**
 * Not failures, as in network-triage: a missing `favicon.ico`, and a `401`
 * from a script's call, which on a public page is usually an optional
 * personalization check with nobody logged in.
 */
export function excused(r: CapturedRequest): boolean {
  if (/\/favicon\.ico$/i.test(withoutQuery(r.url))) return true;
  return r.status === 401 && (r.resourceType === 'fetch' || r.resourceType === 'xhr');
}

/**
 * `network.no-failed-requests`: the page's own requests that ended in a 4xx
 * or 5xx, except those `leave` gives to a more specific check.
 */
export function analyzeFailedRequests(capture: CaptureData, leave: Leave = KEEP_ALL): Analysis {
  const check = checks.failed;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const party = partyOf(capture);
  const errors = capture.requests.filter(
    (r, i) => r.status !== undefined && r.status >= 400 && !excused(r) && !leave(r, i),
  );
  const own = errors.filter((r) => party(r.url) === 'first');
  const page = documentRequest(capture);
  const problems = distinct(own, describe).map((r): Problem => {
    const { says, fix } = statusMeaning(r.status ?? 0);
    // The page itself failing is the worst network defect (agents/network.md, Judgment rules).
    const itself = r === page;
    return {
      title: itself
        ? `The page itself failed with ${String(r.status)}: ${r.url}`
        : `Request failed with ${String(r.status)}: ${describe(r)}`,
      description: `${says} ${itself ? 'This is the page itself' : `The page asked for this ${r.resourceType} while it loaded`} (capture ${capture.id}, ${capture.device}).`,
      recommendation: fix,
      evidence: [request(r)],
      ...(itself ? { severity: 'critical' as const } : {}),
    };
  });
  return conclude(check, capture, {
    value: own.length,
    problems,
    measurements: [{ name: 'failed third-party requests', value: errors.length - own.length, unit: 'count' }],
  });
}

// ---------------------------------------------------------------- requests with no answer

type Failure = 'dns' | 'connection' | 'tls' | 'bad-port' | 'mixed-content' | 'policy' | 'cancelled';

/**
 * Why a request got no answer. After what the browser decided itself, the
 * egress proxy's reason decides: it resolves every host, so a domain that does
 * not exist and an address the safety policy refuses both reach the browser as
 * a failed connection.
 */
export function failureOf(r: CapturedRequest): Failure | undefined {
  const text = r.failure;
  if (text === undefined) return undefined;
  if (text === 'mixed-content') return 'mixed-content';
  if (/ERR_BLOCKED_BY_CLIENT/i.test(text)) return 'policy';
  if (/ERR_ABORTED|cancel/i.test(text)) return 'cancelled';
  if (r.refusal !== undefined)
    return /could not be resolved|has no addresses/.test(r.refusal) ? 'dns' : 'policy';
  if (/NAME_NOT_RESOLVED|NAME_RESOLUTION|hostname could not be found/i.test(text)) return 'dns';
  if (/CERT|SSL|TLS/i.test(text)) return 'tls';
  if (/UNSAFE_PORT/i.test(text)) return 'bad-port';
  return 'connection';
}

export const UNREACHABLE = {
  dns: {
    label: 'DNS lookup failed',
    says: 'The domain does not resolve: a typo in the address, or a service that no longer exists.',
    fix: 'Fix the host name, or remove the reference if the service is gone.',
  },
  connection: {
    label: 'Connection failed',
    says: 'The server did not accept the connection, or closed it before answering.',
    fix: 'Check that the server behind this host is up and accepts connections, or remove the reference.',
  },
  tls: {
    label: 'TLS handshake failed',
    says: 'The secure connection could not be set up: usually a certificate problem.',
    fix: 'Renew or fix the certificate of this host.',
  },
  'bad-port': {
    label: 'Port blocked by browsers',
    says: "Browsers refuse to connect to this port, one of the Fetch Standard's bad ports, so no visitor gets this resource.",
    fix: 'Serve the resource on a standard port such as 443, or remove the reference.',
  },
} as const;

/** A failure that leaves the request with no answer at all, for `network.requests-complete`. */
export const isUnanswered = (failure: Failure | undefined): failure is keyof typeof UNREACHABLE =>
  failure !== undefined && failure in UNREACHABLE;

/**
 * `network.requests-complete`: requests that never got an answer: DNS,
 * connection, TLS or a port browsers refuse, except those `leave` gives to a
 * more specific check.
 */
export function analyzeIncompleteRequests(capture: CaptureData, leave: Leave = KEEP_ALL): Analysis {
  const check = checks.complete;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const party = partyOf(capture);
  const failed = capture.requests.flatMap((r, i) => {
    const failure = failureOf(r);
    return isUnanswered(failure) && !leave(r, i) ? [{ r, failure }] : [];
  });
  const problems = distinct(failed, ({ r }) => describe(r)).map(({ r, failure }): Problem => {
    const { label, says, fix } = UNREACHABLE[failure];
    const thirdParty = party(r.url) === 'third';
    return {
      title: `${label}: ${describe(r)}`,
      description: `${says} The browser reported "${r.failure ?? ''}"${r.refusal ? `, and the egress proxy: ${r.refusal}` : ''}.${thirdParty ? ' The host is a third party.' : ''}`,
      recommendation: fix,
      evidence: [request(r)],
      ...(thirdParty ? { severity: 'minor' as const } : {}),
    };
  });
  const count = (kind: Failure) => capture.requests.filter((r) => failureOf(r) === kind).length;
  return conclude(check, capture, {
    value: failed.length,
    problems,
    measurements: [
      { name: 'blocked by the safety policy', value: count('policy'), unit: 'count' },
      { name: 'cancelled by the page', value: count('cancelled'), unit: 'count' },
    ],
  });
}

// ---------------------------------------------------------------- mixed content

/** Chromium's message for a subresource asked over HTTP from an HTTPS page. */
const MIXED_MESSAGE =
  /^Mixed Content: .*? requested an insecure (\w+) '([^']+)'\. This request (has been blocked|was automatically upgraded)/;

interface Insecure {
  kind: string;
  url: string;
  outcome: 'blocked' | 'upgraded' | 'loaded';
}

/** `network.no-mixed-content`: what an HTTPS page asked for over plain HTTP, and what the browser did with it. */
export function analyzeMixedContent(capture: CaptureData): Analysis {
  const check = checks.mixed;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (schemeOf(capture.finalUrl) !== 'https') {
    return notApplicable(check, capture, 'mixed content exists only on an HTTPS page');
  }
  const reported = capture.console.flatMap((c): Insecure[] => {
    const match = MIXED_MESSAGE.exec(c.text);
    if (!match) return [];
    const [, kind = 'resource', url = '', what] = match;
    return [{ kind, url, outcome: what === 'has been blocked' ? 'blocked' : 'upgraded' }];
  });
  const known = new Set(reported.map((i) => i.url));
  const unreported = capture.requests
    .filter((r) => schemeOf(r.url) === 'http' && !known.has(r.url))
    .map((r): Insecure => ({
      kind: r.resourceType,
      url: r.url,
      outcome: r.failure === 'mixed-content' ? 'blocked' : 'loaded',
    }));
  const insecure = distinct([...reported, ...unreported], (i) => i.url);
  const problems = insecure.map(mixedProblem);
  return conclude(check, capture, { value: insecure.length, problems });
}

function mixedProblem({ kind, url, outcome }: Insecure): Problem {
  const evidence = [note(`${kind} requested over plain HTTP: ${url}`)];
  const recommendation = 'Request it over HTTPS, or with a URL relative to the page.';
  if (outcome === 'upgraded') {
    return {
      title: `Insecure ${kind} upgraded to HTTPS by the browser: ${url}`,
      description: `The page asks for this ${kind} over plain HTTP. The browser upgraded it to HTTPS, which works only while the server also answers on HTTPS.`,
      recommendation,
      evidence,
      severity: 'minor',
    };
  }
  return {
    title: `Insecure ${kind} ${outcome === 'blocked' ? 'blocked' : 'loaded'} on an HTTPS page: ${url}`,
    description:
      outcome === 'blocked'
        ? `The page asks for this ${kind} over plain HTTP, so the browser blocks it: whatever needs it does not work.`
        : `The page loaded this ${kind} over plain HTTP: anyone on the network path can read or change it.`,
    recommendation,
    evidence,
  };
}

// ---------------------------------------------------------------- compression

/** Compression applies from this size on: the tool's threshold, as in network-triage. */
export const COMPRESSION_MIN_BYTES = 1024;

/** HTML, CSS, JavaScript, JSON and SVG, as network-triage lists them. */
const TEXT_TYPE =
  /^(?:text\/(?:html|css|javascript)|application\/(?:javascript|x-javascript|ecmascript|json|[\w.+-]+\+json)|image\/svg\+xml)\b/i;

const sizeOf = (r: CapturedRequest) => r.bodyBytes ?? (Number(r.headers?.['content-length']) || 0);

function isUncompressedText(r: CapturedRequest): boolean {
  if (r.status === undefined || r.status < 200 || r.status >= 300) return false;
  if (!TEXT_TYPE.test(r.headers?.['content-type'] ?? '')) return false;
  const encoding = (r.headers?.['content-encoding'] ?? 'identity').trim().toLowerCase();
  return encoding === 'identity' && sizeOf(r) >= COMPRESSION_MIN_BYTES;
}

/** `network.text-compression`: the page's own text responses over 1 KB sent without compression. */
export function analyzeCompression(capture: CaptureData): Analysis {
  const check = checks.compression;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const party = partyOf(capture);
  const uncompressed = distinct(
    capture.requests.filter((r) => party(r.url) === 'first' && isUncompressedText(r)),
    describe,
  );
  const problems = uncompressed.map((r): Problem => ({
    title: `Text sent without compression: ${r.url}`,
    description: `This ${r.resourceType} response of ${kb(sizeOf(r))} travels without gzip, Brotli or Zstandard, which would send the same content in fewer bytes.`,
    recommendation:
      'Enable gzip, Brotli or Zstandard for text responses on the server or CDN that sends this file.',
    evidence: [request(r), note(`Content-Type: ${r.headers?.['content-type'] ?? ''}; no Content-Encoding`)],
  }));
  return conclude(check, capture, {
    value: uncompressed.length,
    problems,
    measurements: [
      {
        name: 'uncompressed text',
        value: uncompressed.reduce((sum, r) => sum + sizeOf(r), 0),
        unit: 'bytes',
      },
    ],
  });
}

// ---------------------------------------------------------------- cache policy

const DAY = 86_400;
const YEAR = 31_536_000;
const HOUR = 3_600;

/**
 * A file name that carries its content hash, as bundlers emit it: a segment of
 * 8 or more letters and digits with at least one of each (http-delivery). A
 * plain word such as `bootstrap` is not one. Bundlers always keep the file's
 * extension, so a path without one, such as an API path that ends in a UUID,
 * names a resource, not a hashed file.
 */
export function isContentHashed(url: string): boolean {
  const file = withoutQuery(url).split('/').pop() ?? '';
  if (!/\.[a-z\d]+$/i.test(file)) return false;
  const stem = file.replace(/\.[a-z\d]+$/i, '');
  return stem.split(/[.\-_~]/).some((part) => /^(?=.*\d)(?=.*[a-z])[a-z\d]{8,}$/i.test(part));
}

interface CachePolicy {
  noStore: boolean;
  noCache: boolean;
  maxAge: number | undefined;
}

function cachePolicy(header: string | undefined): CachePolicy | undefined {
  if (header === undefined) return undefined;
  const directives = header
    .toLowerCase()
    .split(',')
    .map((d) => d.trim());
  const maxAge = directives.find((d) => d.startsWith('max-age='))?.slice('max-age='.length);
  return {
    noStore: directives.includes('no-store'),
    noCache: directives.includes('no-cache'),
    maxAge: maxAge === undefined ? undefined : Number.parseInt(maxAge, 10),
  };
}

/** A content-hashed file kept less than a day: missing, `no-store`, `no-cache` or a short `max-age`. */
function shortForHashed(r: CapturedRequest): boolean {
  const policy = cachePolicy(r.headers?.['cache-control']);
  if (!policy) return r.headers?.expires === undefined;
  return policy.noStore || policy.noCache || (policy.maxAge ?? 0) < DAY;
}

/** `network.cache-policy`: content-hashed files cached under a day, and an HTML document kept an hour or more. */
export function analyzeCachePolicy(capture: CaptureData): Analysis {
  const check = checks.cache;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const party = partyOf(capture);
  const hashed = distinct(
    capture.requests.filter((r) => party(r.url) === 'first' && r.status === 200 && isHashedAsset(r)),
    describe,
  );
  const underAYear = hashed.filter((r) => {
    const maxAge = cachePolicy(r.headers?.['cache-control'])?.maxAge;
    return maxAge !== undefined && maxAge >= DAY && maxAge < YEAR;
  });
  const html = htmlKeptTooLong(capture);
  const problems = [...hashed.filter(shortForHashed).map(hashedProblem), ...(html ? [html] : [])];
  return conclude(check, capture, {
    value: problems.length,
    problems,
    measurements: [
      { name: 'content-hashed files', value: hashed.length, unit: 'count' },
      { name: 'hashed files kept under a year', value: underAYear.length, unit: 'count' },
    ],
  });
}

const isHashedAsset = (r: CapturedRequest) => r.resourceType !== 'document' && isContentHashed(r.url);

function hashedProblem(r: CapturedRequest): Problem {
  const policy = r.headers?.['cache-control'] ?? 'absent';
  return {
    title: `Content-hashed file with a short cache policy: ${r.url}`,
    description: `Its Cache-Control is "${policy}", so every visit downloads it again (${kb(sizeOf(r))}). Its name changes when its content does, so it can be cached for a year.`,
    recommendation: 'Send Cache-Control: max-age=31536000, immutable for content-hashed files.',
    evidence: [request(r), note(`Cache-Control: ${policy}`)],
  };
}

const keptLong = (policy: CachePolicy | undefined) =>
  policy !== undefined && !policy.noStore && !policy.noCache && (policy.maxAge ?? 0) >= HOUR;

/** The HTML document kept by browsers an hour or more without revalidation: `review` in http-delivery. */
function htmlKeptTooLong(capture: CaptureData): Problem | undefined {
  const html = documentRequest(capture);
  const header = html?.headers?.['cache-control'] ?? '';
  if (!html || !keptLong(cachePolicy(header))) return undefined;
  return {
    title: 'The HTML document is kept by browsers for an hour or more',
    description: `Its Cache-Control is "${header}". Browsers keep it after a deploy, and an old copy can point to files the deploy removed; unlike a CDN copy, it cannot be purged.`,
    recommendation:
      'Send Cache-Control: no-cache, or a short max-age, with an ETag or Last-Modified for the HTML document.',
    evidence: [request(html), note(`Cache-Control: ${header}`)],
  };
}

// ---------------------------------------------------------------- time to first byte

/** `network.ttfb`: the page's time to first byte, a lab value from one load. */
export function analyzeTimeToFirstByte(capture: CaptureData): Analysis {
  const check = checks.ttfb;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const ttfb = capture.timing.timeToFirstByteMs;
  if (ttfb === undefined) {
    return inconclusive(check, capture, 'the browser did not report the timing of the page load');
  }
  const value = Math.round(ttfb);
  const slow = value > (check.threshold?.pass ?? Number.POSITIVE_INFINITY);
  const problems: Problem[] = slow
    ? [
        {
          title: 'The server is slow to start answering the page',
          description: `The first byte of the page arrived after ${String(value)} ms in this run (a lab value from one load, redirects included). web.dev calls up to 800 ms good and above 1,800 ms poor, as a rough guide.`,
          recommendation:
            'Find where the server spends the time before it answers: caching at the CDN, server rendering or slow back-end calls.',
          evidence: [note(`Time to first byte: ${String(value)} ms`)],
        },
      ]
    : [];
  return conclude(check, capture, { value, problems });
}

// ---------------------------------------------------------------- agent metrics

/** The network's totals on the page load, for the judge. */
export function networkMetrics(capture: CaptureData | undefined): Record<string, number> {
  if (!capture) return {};
  const party = partyOf(capture);
  const failed = capture.requests.filter(
    (r) => (r.status !== undefined && r.status >= 400 && !excused(r)) || isUnanswered(failureOf(r)),
  );
  const thirdPartySites = new Set(
    capture.requests.filter((r) => party(r.url) === 'third').map((r) => siteOf(hostOf(r.url) ?? '')),
  );
  return {
    'network.requests': capture.requests.length,
    'network.failed-requests': failed.length,
    'network.transferred-bytes': capture.requests.reduce((sum, r) => sum + (r.bodyBytes ?? 0), 0),
    'network.uncompressed-text-bytes': capture.requests
      .filter((r) => party(r.url) === 'first' && isUncompressedText(r))
      .reduce((sum, r) => sum + sizeOf(r), 0),
    'network.third-party-sites': thirdPartySites.size,
  };
}
