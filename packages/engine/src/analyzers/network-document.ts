/**
 * The network agent's analyzers over the main document (docs/CHECKS.md,
 * Network; skills security-headers and http-delivery): how it is served, the
 * headers it sends and the redirects before it. Passive only: they read what
 * the page load already received, and never send anything.
 */
import { requireCheck } from '../checks/catalog.ts';
import { schemeOf } from '../core/urls.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, notApplicable, note, obstructed, type Problem } from './conclude.ts';

const checks = {
  https: requireCheck('network.https'),
  headers: requireCheck('network.security-headers'),
  version: requireCheck('network.no-version-disclosure'),
  redirects: requireCheck('network.redirect-chain'),
};

// ---------------------------------------------------------------- HTTPS

/** A password field in the page's markup, as the capture serialized it. */
const PASSWORD_FIELD = /<input\b[^<>]*\btype=["']?password\b/i;

/** `network.https`: the page is served over HTTPS; a loopback origin is a secure context and exempt. */
export function analyzeHttps(capture: CaptureData): Analysis {
  const check = checks.https;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (schemeOf(capture.finalUrl) === 'https') return conclude(check, capture, { problems: [] });
  if (capture.secureContext === true) {
    return notApplicable(
      check,
      capture,
      'the page is on a loopback origin, which browsers treat as a secure context (W3C Secure Contexts)',
    );
  }
  const asksPassword = PASSWORD_FIELD.test(capture.dom.html);
  return conclude(check, capture, {
    problems: [
      {
        title: asksPassword
          ? 'The page asks for a password over plain HTTP'
          : 'The page is served over plain HTTP',
        description: `Everything the page sends and receives travels unencrypted, so anyone on the network path can read or change it${asksPassword ? ', including the password typed into it' : ''}. ASVS 5.0 requirement 12.2.1 asks for TLS on every connection to an external HTTP service.`,
        recommendation:
          'Serve the page over HTTPS, and send HTTP visitors there with one permanent redirect.',
        evidence: [note(`Final URL: ${capture.finalUrl}`)],
        ...(asksPassword ? { severity: 'critical' as const } : {}),
      },
    ],
  });
}

// ---------------------------------------------------------------- security headers

/** HSTS kept for less than a year is weak (security-headers skill); OWASP recommends two years. */
export const HSTS_MIN_MAX_AGE = 31_536_000;

/** The directives of every policy in a header value, by name; a later duplicate does not replace an earlier one. */
function directives(policy: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of policy.split(/[;,\n]/)) {
    const [name = '', ...values] = part.trim().split(/\s+/);
    if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), values.join(' '));
  }
  return map;
}

/** A CSP that lets inline scripts or `eval` run without a nonce or hash to vouch for them. */
function weakScripts(policy: Map<string, string>): string | undefined {
  const scripts = policy.get('script-src') ?? policy.get('default-src');
  if (scripts === undefined) return undefined;
  if (/'nonce-|'sha(?:256|384|512)-/.test(scripts)) return undefined;
  const allowed = ["'unsafe-inline'", "'unsafe-eval'"].filter((keyword) => scripts.includes(keyword));
  return allowed.length > 0 ? allowed.join(' and ') : undefined;
}

/** The CSP a `<meta http-equiv>` declares in the markup; `frame-ancestors` is ignored there. */
function metaPolicy(html: string): string | undefined {
  // Up to the next `<`, so markup that never closes a tag is read once, not once per tag.
  const tags = html.match(/<meta\b[^<>]*>/gi) ?? [];
  const tag = tags.find((t) => /http-equiv=["']?content-security-policy/i.test(t));
  return tag ? /\bcontent=(["'])(.*?)\1/i.exec(tag)?.[2] : undefined;
}

interface HeaderRule {
  header: string;
  /** Why it is weak or missing, or undefined when it is sound. */
  problem: (value: string | undefined) => string | undefined;
  risk: string;
  recommended: string;
}

function headerRules(capture: CaptureData): HeaderRule[] {
  const headers = capture.headers;
  const csp = headers['content-security-policy'];
  const policy = directives([csp, metaPolicy(capture.dom.html)].filter(Boolean).join(';'));
  const rules: HeaderRule[] = [
    {
      header: 'Content-Security-Policy',
      problem: () => {
        if (policy.size === 0) return 'missing';
        const weak = weakScripts(policy);
        return weak ? `allows ${weak} scripts without a nonce or hash` : undefined;
      },
      risk: 'Without a policy that restricts scripts, an injected script runs with the full rights of the page.',
      recommended:
        "default-src 'self'; form-action 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    },
    {
      header: 'X-Content-Type-Options',
      problem: (value) => (value?.trim().toLowerCase() === 'nosniff' ? undefined : 'missing'),
      risk: 'Without nosniff, a browser may guess the type of a response and run a file as a script.',
      recommended: 'nosniff',
    },
    {
      header: 'X-Frame-Options',
      // CSP frame-ancestors replaces it, but only when sent as a header.
      problem: (value) =>
        /^(?:deny|sameorigin)$/i.test(value?.trim() ?? '') ||
        (csp !== undefined && directives(csp).has('frame-ancestors'))
          ? undefined
          : 'missing',
      risk: 'Any site can show this page in a frame and trick visitors into clicking on it (clickjacking).',
      recommended: "deny, or Content-Security-Policy: frame-ancestors 'none'",
    },
    {
      header: 'Referrer-Policy',
      problem: (value) => {
        if (value === undefined) return 'missing';
        return /unsafe-url/i.test(value) ? 'set to unsafe-url' : undefined;
      },
      risk: 'Without it, what the Referer header tells other sites about the page URL depends on each browser.',
      recommended: 'no-referrer, or strict-origin-when-cross-origin',
    },
  ];
  if (schemeOf(capture.finalUrl) !== 'https') return rules;
  return [
    {
      header: 'Strict-Transport-Security',
      problem: (value) => {
        if (value === undefined) return 'missing';
        const maxAge = Number(/max-age=(\d+)/i.exec(value)?.[1] ?? 0);
        return maxAge < HSTS_MIN_MAX_AGE ? `max-age is under one year (${String(maxAge)} s)` : undefined;
      },
      risk: 'Without it, a visitor who types the address or follows an http:// link can be intercepted before the redirect to HTTPS.',
      recommended: 'max-age=63072000; includeSubDomains',
    },
    ...rules,
  ];
}

/** Recommended at `info` only by the security-headers skill: counted, never a finding. */
const OPTIONAL_HEADERS = [
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'x-permitted-cross-domain-policies',
];

/** `network.security-headers`: the main document's headers against the OWASP Secure Headers Project. */
export function analyzeSecurityHeaders(capture: CaptureData): Analysis {
  const check = checks.headers;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const problems = headerRules(capture).flatMap(({ header, problem, risk, recommended }): Problem[] => {
    const value = capture.headers[header.toLowerCase()];
    const why = problem(value);
    if (why === undefined) return [];
    return [
      {
        title:
          why === 'missing' ? `Missing security header: ${header}` : `Weak security header: ${header} ${why}`,
        description: `${risk} ${why === 'missing' ? 'The page does not send it.' : `The page sends "${value ?? ''}".`}`,
        recommendation: `Send ${header}: ${recommended}.`,
        evidence: [note(value === undefined ? `${header}: absent` : `${header}: ${value}`)],
      },
    ];
  });
  const optionalMissing = OPTIONAL_HEADERS.filter((name) => capture.headers[name] === undefined).length;
  return conclude(check, capture, {
    value: problems.length,
    problems,
    measurements: [{ name: 'optional headers missing', value: optionalMissing, unit: 'count' }],
  });
}

// ---------------------------------------------------------------- software versions

/**
 * The OWASP Secure Headers Project's headers to remove, as its
 * ci/headers_remove.json lists them (commit 3d1eecd, updated 2026-11-23,
 * Apache-2.0): they disclose the technology behind a site.
 */
export const HEADERS_TO_REMOVE: readonly string[] = [
  '$wsep',
  'Host-Header',
  'K-Proxy-Request',
  'Liferay-Portal',
  'OracleCommerceCloud-Version',
  'Pega-Host',
  'Powered-By',
  'Product',
  'Server',
  'SourceMap',
  'TeamCity-Node-Id',
  'X-AspNet-Version',
  'X-AspNetMvc-Version',
  'X-Atmosphere-error',
  'X-Atmosphere-first-request',
  'X-Atmosphere-tracking-id',
  'X-B3-ParentSpanId',
  'X-B3-Sampled',
  'X-B3-SpanId',
  'X-B3-TraceId',
  'X-BEServer',
  'X-Backside-Transport',
  'X-CF-Powered-By',
  'X-CMS',
  'X-CalculatedBETarget',
  'X-Cocoon-Version',
  'X-Content-Encoded-By',
  'X-Datadog-Origin',
  'X-Datadog-Parent-Id',
  'X-Datadog-Sampling-Priority',
  'X-Datadog-Tags',
  'X-Datadog-Trace-Id',
  'X-DiagInfo',
  'X-Envoy-Attempt-Count',
  'X-Envoy-External-Address',
  'X-Envoy-Internal',
  'X-Envoy-Original-Dst-Host',
  'X-Envoy-Upstream-Service-Time',
  'X-FEServer',
  'X-Framework',
  'X-Generated-By',
  'X-Generator',
  'X-Gitlab-Meta',
  'X-Jitsi-Release',
  'X-Joomla-Version',
  'X-Kong-Admin-Latency',
  'X-Kong-Client-Latency',
  'X-Kong-Proxy-Latency',
  'X-Kong-Request-Id',
  'X-Kong-Response-Latency',
  'X-Kong-Third-Party-Latency',
  'X-Kong-Total-Latency',
  'X-Kong-Upstream-Latency',
  'X-Kong-Upstream-Status',
  'X-Kubernetes-PF-FlowSchema-UI',
  'X-Kubernetes-PF-PriorityLevel-UID',
  'X-LiteSpeed-Cache',
  'X-LiteSpeed-Purge',
  'X-LiteSpeed-Tag',
  'X-LiteSpeed-Vary',
  'X-Litespeed-Cache-Control',
  'X-Mod-Pagespeed',
  'X-Nextjs-Cache',
  'X-Nextjs-Matched-Path',
  'X-Nextjs-Page',
  'X-Nextjs-Redirect',
  'X-OWA-Version',
  'X-Old-Content-Length',
  'X-OneAgent-JS-Injection',
  'X-Page-Speed',
  'X-Php-Version',
  'X-Powered-By',
  'X-Powered-By-Plesk',
  'X-Powered-CMS',
  'X-Redirect-By',
  'X-Server-Powered-By',
  'X-SourceFiles',
  'X-SourceMap',
  'X-Turbo-Charged-By',
  'X-Tyk-Trace-Id',
  'X-Umbraco-Version',
  'X-Varnish-Backend',
  'X-Varnish-Server',
  'X-Woodpecker-Version',
  'X-dtAgentId',
  'X-dtHealthCheck',
  'X-dtInjectedServlet',
  'X-ruxit-JS-Agent',
];

const REMOVE = new Map(HEADERS_TO_REMOVE.map((name) => [name.toLowerCase(), name]));

/**
 * Whether a header value names a version: any digit in a header named for a
 * version or release; elsewhere a product with its version (`Apache/2.4.41`,
 * `WordPress 6.4.2`, RFC 9110 product tokens) or a bare dotted version.
 * Latencies, trace IDs and node names such as `ECS (dcb/7F84)` are not versions.
 */
export function revealsVersion(name: string, value: string): boolean {
  if (/version|release/i.test(name)) return /\d/.test(value);
  return (
    /^v?\d+(?:\.\d+)+(?![\d.])/.test(value.trim()) ||
    /[a-z][\w.+-]*\/v?\d+(?:\.\d+)*(?![\w.])/i.test(value) ||
    /[a-z][\w+-]*\s+v?\d+(?:\.\d+)*(?![\w.])/i.test(value)
  );
}

/** `network.no-version-disclosure`: headers of the OWASP removal list that name a software version. */
export function analyzeVersionDisclosure(capture: CaptureData): Analysis {
  const check = checks.version;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const listed = Object.entries(capture.headers).flatMap(([name, value]) => {
    const canonical = REMOVE.get(name.toLowerCase());
    return canonical === undefined ? [] : [{ name: canonical, value }];
  });
  const versioned = listed.filter(({ name, value }) => revealsVersion(name, value));
  const problems = versioned.map(({ name, value }): Problem => ({
    title: `The ${name} header reveals a software version`,
    description: `It says "${value}": anyone can look up the known vulnerabilities of that exact version. The OWASP Secure Headers Project lists ${name} among the headers to remove.`,
    recommendation: `Remove the ${name} header, or at least the version in it.`,
    evidence: [note(`${name}: ${value}`)],
  }));
  return conclude(check, capture, {
    value: versioned.length,
    problems,
    measurements: [
      { name: 'headers naming software', value: listed.length - versioned.length, unit: 'count' },
    ],
  });
}

// ---------------------------------------------------------------- redirects

/** `network.redirect-chain`: the server's redirects before the page; the browser's own HSTS upgrades cost no round trip. */
export function analyzeRedirects(capture: CaptureData): Analysis {
  const check = checks.redirects;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const hops = capture.redirects.filter((hop) => hop.internal !== true);
  const chain = [...hops.map((hop) => hop.url), capture.finalUrl];
  const limit = check.threshold?.pass ?? Number.POSITIVE_INFINITY;
  const problems = [hops.length > limit ? longChain(chain) : undefined, downgrade(chain)].filter(
    (p): p is Problem => p !== undefined,
  );
  return conclude(check, capture, {
    value: hops.length,
    problems,
    measurements: [
      {
        name: 'redirects the browser made itself',
        value: capture.redirects.length - hops.length,
        unit: 'count',
      },
      { name: 'temporary upgrade to HTTPS', value: temporaryUpgrade(hops) ? 1 : 0, unit: 'count' },
    ],
  });
}

function longChain(chain: readonly string[]): Problem {
  return {
    title: `The page is reached through ${String(chain.length - 1)} redirects`,
    description: `Each redirect costs a round trip before the page starts to load, and a new connection when the host changes. The chain: ${chain.join(' → ')}.`,
    recommendation: 'Link to the final URL, and make each old address redirect straight to it.',
    evidence: [note(`Redirects: ${chain.join(' → ')}`)],
  };
}

/** A hop to plain HTTP after an HTTPS one. */
function downgrade(chain: readonly string[]): Problem | undefined {
  const at = chain.findIndex(
    (url, i) => i > 0 && schemeOf(url) === 'http' && schemeOf(chain[i - 1] ?? '') === 'https',
  );
  if (at < 1) return undefined;
  return {
    title: 'A redirect passes through plain HTTP after HTTPS',
    description: `The chain goes from ${chain[at - 1] ?? ''} to ${chain[at] ?? ''}: on that hop, anyone on the network path can read or change the redirect.`,
    recommendation: 'Make every redirect point to an HTTPS URL.',
    evidence: [note(`Redirects: ${chain.join(' → ')}`)],
  };
}

/** HTTP to HTTPS with a temporary redirect, which every visit pays again: `info` in http-delivery, so counted only. */
function temporaryUpgrade(hops: CaptureData['redirects']): boolean {
  const [first] = hops;
  return (
    first !== undefined && schemeOf(first.url) === 'http' && (first.status === 302 || first.status === 307)
  );
}
