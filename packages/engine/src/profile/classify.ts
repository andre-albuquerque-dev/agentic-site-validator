/**
 * Turns what reconnaissance read into the site profile (ADR-0009, section 1):
 * the obstacle, if any (ADR-0010), the page type, the rendering mode, the
 * technologies and the features, each conclusion with the signal behind it.
 * Rules are tables, tried in order; the first that matches decides.
 */
import { getDomain } from 'tldts';
import type { PageType, ProfileEvidence, Rendering, SiteProfile } from '../schemas/contract.ts';
import { languageOf } from './language.ts';
import type { PageSignals, ProbeHit } from './signals.ts';

export interface ProfileInput {
  url: string;
  finalUrl: string;
  redirects: string[];
  status: number | undefined;
  signals: PageSignals;
  /** Length of the text in the HTML as the server sent it, before scripts ran. */
  rawTextLength: number | undefined;
  requests: { total: number; thirdParty: number };
  /** Extra features found outside the page's markup, with their evidence. */
  observed: readonly ProfileEvidence[];
}

type Blocked = NonNullable<SiteProfile['blocked']>;

const CHALLENGE_STATUS = new Set([403, 429, 503]);
const CHALLENGE_WORDING =
  /just a moment|attention required|checking your browser|verify(ing)? (that )?you are (a )?human|are you a robot|um momento|verificando (o )?seu navegador|comprobando (tu|su) navegador/i;
const GEO_WORDING =
  /(not|isn't) available in your (country|region|location)|unavailable in your (country|region)|n[aã]o est[aá] dispon[ií]vel (no seu|em seu|na sua) (pa[ií]s|regi[aã]o)|no est[aá] disponible en (tu|su) (pa[ií]s|regi[oó]n)/i;
const LOGIN_WORDING = /\blog ?in\b|\bsign ?in\b|\bentrar\b|\bacessar\b|iniciar sesi[oó]n/i;
const ADD_TO_CART =
  /add to (cart|bag|basket)|buy now|adicionar (ao|à) (carrinho|sacola)|comprar agora|añadir al carrito|comprar ahora/i;
const PRICE = /(?:R\$|US\$|\$|€|£)\s?\d|\d\s?€/;
const CALL_TO_ACTION =
  /get started|start (for )?free|try (it )?(for )?free|sign up|request a demo|book a demo|comece|começar|experimente|cadastre-se|teste gr[aá]tis|empieza|comienza|prueba gratis|reg[ií]strate/i;
const DOCS_GENERATORS = /^(docusaurus|mkdocs|sphinx|vitepress|vuepress|gitbook|docsify|nextra|starlight)/i;

const STORE_TYPES = new Set(['Product', 'ProductGroup', 'Offer', 'AggregateOffer']);
const ARTICLE_TYPES = new Set(['Article', 'NewsArticle', 'BlogPosting', 'Report', 'ScholarlyArticle']);

/** What the obstacle rules read: enough to run them on any capture, not only reconnaissance (ADR-0018). */
export type ObstacleInput = Pick<ProfileInput, 'status' | 'redirects' | 'signals'>;

interface ObstacleRule {
  kind: string;
  test: (input: ObstacleInput) => string | undefined;
}

const words = (s: PageSignals) => `${s.title}\n${s.text}`;
const firstChallenge = (s: PageSignals): ProbeHit | undefined => s.challenges[0];

/** Obstacles that keep the tool from the page: reported as blocked, never as site defects (ADR-0010). */
const OBSTACLES: readonly ObstacleRule[] = [
  {
    kind: 'geo-block',
    test: ({ status }) =>
      status === 451 ? 'the server answered 451 Unavailable For Legal Reasons' : undefined,
  },
  {
    kind: 'geo-block',
    test: ({ signals }) =>
      signals.textLength < 3_000 && GEO_WORDING.test(signals.text)
        ? 'the page says it is not available in this country or region'
        : undefined,
  },
  {
    kind: 'bot-challenge',
    test: ({ status, signals }) => {
      const hit = firstChallenge(signals);
      const dominant = (status !== undefined && CHALLENGE_STATUS.has(status)) || signals.textLength < 1_500;
      return hit && dominant ? `${hit.name} on the page (${hit.signal})` : undefined;
    },
  },
  {
    kind: 'bot-challenge',
    test: ({ status, signals }) =>
      status !== undefined && CHALLENGE_STATUS.has(status) && CHALLENGE_WORDING.test(signals.title)
        ? `the server answered ${status} with a browser check ("${signals.title}")`
        : undefined,
  },
  {
    kind: 'auth-wall',
    test: ({ status }) =>
      status === 401 || status === 407 ? `the server answered ${status}: authentication required` : undefined,
  },
  {
    kind: 'auth-wall',
    test: ({ redirects, signals }) =>
      redirects.length > 0 && signals.counts.passwordFields > 0 && LOGIN_WORDING.test(words(signals))
        ? 'the request was redirected to a login page'
        : undefined,
  },
  {
    kind: 'rate-limited',
    test: ({ status }) => (status === 429 ? 'the server answered 429 Too Many Requests' : undefined),
  },
  {
    kind: 'access-denied',
    test: ({ status }) =>
      status === 403 ? 'the server answered 403 Forbidden, possibly a firewall' : undefined,
  },
];

export function obstacleOf(input: ObstacleInput): Blocked | undefined {
  for (const { kind, test } of OBSTACLES) {
    const reason = test(input);
    if (reason) return { kind, reason };
  }
  return undefined;
}

interface PageTypeRule {
  type: PageType;
  test: (input: ProfileInput, rendering: Rendering) => string | undefined;
}

const structured = (s: PageSignals, types: Set<string>) => s.structuredTypes.find((t) => types.has(t));
const named = (s: PageSignals, pattern: RegExp) => s.controlNames.find((n) => pattern.test(n));

/** Page types, most specific evidence first: the status, structured data, generators, then the DOM. */
const PAGE_TYPES: readonly PageTypeRule[] = [
  {
    type: 'error',
    test: ({ status }) => (status !== undefined && status >= 400 ? `HTTP status ${status}` : undefined),
  },
  {
    type: 'store',
    test: ({ signals }) => {
      const type = structured(signals, STORE_TYPES);
      return type ? `structured data of type ${type}` : undefined;
    },
  },
  {
    type: 'article',
    test: ({ signals }) => {
      const type = structured(signals, ARTICLE_TYPES);
      return type ? `structured data of type ${type}` : undefined;
    },
  },
  {
    type: 'store',
    test: ({ signals }) =>
      signals.ogType?.toLowerCase() === 'product' ? 'Open Graph type product' : undefined,
  },
  {
    type: 'article',
    test: ({ signals }) =>
      signals.ogType?.toLowerCase() === 'article' ? 'Open Graph type article' : undefined,
  },
  {
    type: 'docs',
    test: ({ signals }) =>
      signals.generator && DOCS_GENERATORS.test(signals.generator)
        ? `generated by ${signals.generator}`
        : undefined,
  },
  {
    type: 'store',
    test: ({ signals }) => {
      const control = named(signals, ADD_TO_CART);
      return control && PRICE.test(signals.text) ? `a price and a "${control}" control` : undefined;
    },
  },
  {
    type: 'article',
    test: ({ signals: { counts, textLength } }) =>
      counts.articles > 0 && counts.times > 0 && textLength >= 1_200
        ? 'an article element with a date and long text'
        : undefined,
  },
  {
    type: 'docs',
    test: ({ signals: { counts } }) =>
      counts.codeBlocks >= 3 && counts.navs > 0 && counts.headings >= 5
        ? `${counts.codeBlocks} code blocks, navigation and ${counts.headings} headings`
        : undefined,
  },
  {
    type: 'form',
    test: ({ signals: { counts, textLength } }) =>
      counts.forms > 0 && counts.fields >= 2 && textLength < 2_500
        ? `${counts.fields} form fields on a page with little other text`
        : undefined,
  },
  {
    type: 'app',
    test: ({ signals: { counts } }, rendering) => {
      if (counts.applications > 0) return 'an element with role="application"';
      return rendering === 'client' && counts.links < 15 ? 'rendered by scripts, with few links' : undefined;
    },
  },
  {
    type: 'landing',
    test: ({ signals }) => {
      const control = named(signals, CALL_TO_ACTION);
      return control && signals.counts.h1 > 0 && signals.counts.sections >= 2
        ? `a headline, ${signals.counts.sections} sections and a "${control}" call to action`
        : undefined;
    },
  },
];

export function pageTypeOf(input: ProfileInput, rendering: Rendering): { type: PageType; signal: string } {
  for (const { type, test } of PAGE_TYPES) {
    const signal = test(input, rendering);
    if (signal) return { type, signal };
  }
  return { type: 'unknown', signal: 'no rule matched' };
}

/** Client-rendered when the server's HTML holds under a quarter of the text the page ends up showing. */
export function renderingOf(rawTextLength: number | undefined, renderedLength: number): Rendering {
  if (rawTextLength === undefined || renderedLength < 200) return 'unknown';
  return rawTextLength < renderedLength / 4 ? 'client' : 'server';
}

/** The technology a `generator` meta tag names, without its version. */
export function generatorName(generator: string | undefined): string | undefined {
  const name = generator?.trim().split(/\s+/)[0];
  return name && /^[A-Za-z][\w.-]*$/.test(name) ? name : undefined;
}

const hitEvidence = (kind: string) => (hit: ProbeHit) => ({
  subject: `${kind}:${hit.name}`,
  signal: hit.count > 1 ? `${hit.signal} ×${hit.count}` : hit.signal,
});

function technologies(signals: PageSignals): { names: string[]; evidence: ProfileEvidence[] } {
  const evidence = signals.technologies.map(hitEvidence('technology'));
  const generator = generatorName(signals.generator);
  const known = signals.technologies.map((t) => t.name.toLowerCase());
  if (generator && !known.includes(generator.toLowerCase())) {
    evidence.push({
      subject: `technology:${generator}`,
      signal: `generator meta tag "${signals.generator ?? ''}"`,
    });
  }
  return { names: evidence.map((e) => e.subject.slice('technology:'.length)), evidence };
}

export function buildProfile(input: ProfileInput): SiteProfile {
  const { signals } = input;
  const rendering = renderingOf(input.rawTextLength, signals.textLength);
  const pageType = pageTypeOf(input, rendering);
  const blocked = obstacleOf(input);
  const techs = technologies(signals);
  const language = languageOf(signals);
  const features = [...signals.features.map(hitEvidence('feature')), ...input.observed];
  const { counts } = signals;
  return {
    url: input.url,
    finalUrl: input.finalUrl,
    redirects: input.redirects,
    ...(input.status === undefined ? {} : { status: input.status }),
    pageType: pageType.type,
    rendering,
    language: language.language,
    technologies: techs.names,
    features: features.map((f) => f.subject.slice('feature:'.length)),
    inventory: {
      links: counts.links,
      buttons: counts.buttons,
      forms: counts.forms,
      fields: counts.fields,
      images: counts.images,
      iframes: counts.iframes,
      videos: counts.videos,
      headings: counts.headings,
      requests: input.requests.total,
      thirdPartyRequests: input.requests.thirdParty,
    },
    evidence: [
      ...(blocked ? [{ subject: `blocked:${blocked.kind}`, signal: blocked.reason }] : []),
      { subject: `page-type:${pageType.type}`, signal: pageType.signal },
      { subject: `rendering:${rendering}`, signal: renderingSignal(input.rawTextLength, signals.textLength) },
      ...language.evidence,
      ...techs.evidence,
      ...features,
    ],
    ...(blocked ? { blocked } : {}),
  };
}

function renderingSignal(raw: number | undefined, rendered: number): string {
  if (raw === undefined) return 'the HTML the server sent could not be read';
  return `the HTML holds ${raw} characters of text; the rendered page shows ${rendered}`;
}

/**
 * The site a host belongs to, to tell first-party requests from third-party
 * ones: its registrable domain under the Public Suffix List, private section
 * included, as browsers scope cookies. So `user.github.io` and
 * `prefeitura.sp.gov.br` are sites of their own. An IP address or a single
 * label such as `localhost` is its own site.
 */
export function siteOf(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  // The browser already parsed the host; leniency keeps a label with `_` from becoming a site of its own.
  return getDomain(host, { allowPrivateDomains: true, validateHostname: false }) ?? host;
}
