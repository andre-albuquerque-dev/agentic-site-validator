/**
 * The network and navigation guards (ADR-0009, section 6, and ADR-0011):
 * whether a request the browser makes may go out. During the initial page
 * load the page does what it does for any visitor. After it, only safe methods
 * and GraphQL queries go out, plus documented read-only search endpoints while
 * a search scenario types, and the page may not navigate away. Anything else
 * is aborted and reported as blocked by the safety policy, never as a failure.
 */

export type GuardPhase = 'load' | 'interactive' | 'search';

export interface RequestFacts {
  method: string;
  url: string;
  /** A navigation of the page's main frame: a link, a form or a script taking the page away. */
  mainFrameNavigation: boolean;
  /** The request body as text, when there is one. */
  body?: string | undefined;
}

export type GuardDecision = { allow: true; rule: string } | { allow: false; rule: string; reason: string };

/** Safe methods (RFC 9110, section 9.2.1), plus the CORS preflight. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Hosted search services that take read-only queries over POST (ADR-0011).
 * A new entry needs the service's documentation and a fixture test.
 */
export const SEARCH_ENDPOINTS = [
  {
    service: 'Algolia Search API',
    docs: 'https://www.algolia.com/doc/rest-api/search/search-single-index',
    host: /^[a-z0-9]+(?:-dsn)?\.algolia\.net$|^[a-z0-9]+-[1-3]\.algolianet\.com$/,
    path: /^\/1\/indexes\/(?:[^/]+\/query|\*\/queries)$/,
  },
] as const;

function isSearchEndpoint({ method, url }: RequestFacts): boolean {
  const { protocol, hostname, pathname } = new URL(url);
  return (
    method === 'POST' &&
    protocol === 'https:' &&
    SEARCH_ENDPOINTS.some((endpoint) => endpoint.host.test(hostname) && endpoint.path.test(pathname))
  );
}

/** Comments and string values, which may contain any word. */
const NOT_STRUCTURE = /#[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"/g;
const TOKEN = /[{}()]|[A-Za-z_]\w*/g;

/**
 * The keyword of each top-level definition in a GraphQL document: `query`,
 * `mutation`, `subscription` or `fragment`. A document that opens with a bare
 * selection set is a query. Undefined when the braces do not balance.
 */
export function definitionKeywords(document: string): string[] | undefined {
  const scan = new DefinitionScan();
  for (const [token] of document.replace(NOT_STRUCTURE, ' ').matchAll(TOKEN)) {
    if (!scan.read(token)) return undefined;
  }
  return scan.depth === 0 ? scan.keywords : undefined;
}

/** Walks the tokens, tracking nesting to find where each top-level definition starts. */
class DefinitionScan {
  readonly keywords: string[] = [];
  depth = 0;
  #atDefinition = true;

  /** Reads one token; false when the braces stop balancing. */
  read(token: string): boolean {
    if (token === '{' || token === '(') this.#open(token);
    else if (token === '}' || token === ')') this.#close(token);
    else this.#word(token);
    return this.depth >= 0;
  }

  #open(token: string): void {
    // A selection set where a definition starts is the query shorthand.
    if (token === '{') this.#word('query');
    this.#atDefinition = false;
    this.depth++;
  }

  #close(token: string): void {
    this.depth--;
    this.#atDefinition = this.depth === 0 && token === '}';
  }

  #word(token: string): void {
    if (this.depth !== 0 || !this.#atDefinition) return;
    this.keywords.push(token);
    this.#atDefinition = false;
  }
}

/** The GraphQL documents in a JSON body, single or batched; undefined when it is not GraphQL. */
function graphqlDocuments(body: string | undefined): string[] | undefined {
  if (!body) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  const operations: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const documents = operations.map((op) =>
    typeof op === 'object' && op !== null && 'query' in op && typeof op.query === 'string'
      ? op.query
      : undefined,
  );
  return documents.length > 0 && documents.every((d) => d !== undefined) ? documents : undefined;
}

/**
 * Characters of a body the guard reads as GraphQL. Real queries are a few
 * kilobytes; reading a larger body would cost the run's own time on every
 * request, so it is not a query here.
 */
export const MAX_GRAPHQL_BODY = 64 * 1024;

/**
 * A POST whose every operation is a query. Persisted queries sent without the
 * document cannot be checked, so they are not queries here.
 */
export function isGraphQLQuery({ method, body }: RequestFacts): boolean {
  if (method !== 'POST' || (body?.length ?? 0) > MAX_GRAPHQL_BODY) return false;
  const documents = graphqlDocuments(body);
  return (
    documents?.every((document) => {
      const keywords = definitionKeywords(document);
      return keywords?.includes('query') && keywords.every((k) => k === 'query' || k === 'fragment');
    }) ?? false
  );
}

interface Rule {
  name: string;
  phases: readonly GuardPhase[];
  allow: boolean;
  matches: (request: RequestFacts) => boolean;
  reason?: string;
}

const AFTER_LOAD: readonly GuardPhase[] = ['interactive', 'search'];

/** The first rule that matches decides. */
const RULES: readonly Rule[] = [
  { name: 'initial-load', phases: ['load'], allow: true, matches: () => true },
  {
    name: 'navigation-guard',
    phases: AFTER_LOAD,
    allow: false,
    matches: (r) => r.mainFrameNavigation,
    reason: 'the page tried to navigate away after the initial load',
  },
  { name: 'safe-method', phases: AFTER_LOAD, allow: true, matches: (r) => SAFE_METHODS.has(r.method) },
  { name: 'graphql-query', phases: AFTER_LOAD, allow: true, matches: isGraphQLQuery },
  { name: 'search-endpoint', phases: ['search'], allow: true, matches: isSearchEndpoint },
];

export function decide(phase: GuardPhase, request: RequestFacts): GuardDecision {
  const rule = RULES.find((r) => r.phases.includes(phase) && r.matches(request));
  if (rule?.allow) return { allow: true, rule: rule.name };
  if (rule) return { allow: false, rule: rule.name, reason: rule.reason ?? rule.name };
  return {
    allow: false,
    rule: 'network-guard',
    reason: `${request.method} requests are not sent after the initial load`,
  };
}
