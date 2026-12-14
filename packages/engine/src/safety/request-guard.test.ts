import { describe, expect, it } from 'vitest';
import {
  decide,
  definitionKeywords,
  isGraphQLQuery,
  MAX_GRAPHQL_BODY,
  type RequestFacts,
} from './request-guard.ts';

const get = (url = 'https://shop.example/api/items'): RequestFacts => ({
  method: 'GET',
  url,
  mainFrameNavigation: false,
});
const post = (body?: string, url = 'https://shop.example/graphql'): RequestFacts => ({
  method: 'POST',
  url,
  mainFrameNavigation: false,
  body,
});
const gql = (query: string) => JSON.stringify({ query, variables: { id: 1 } });

describe('network guard', () => {
  it('lets the initial load do what it does for any visitor', () => {
    expect(decide('load', post('a=1', 'https://shop.example/analytics'))).toEqual({
      allow: true,
      rule: 'initial-load',
    });
    expect(decide('load', { ...get(), mainFrameNavigation: true }).allow).toBe(true);
  });

  it.each(['GET', 'HEAD', 'OPTIONS'])('allows %s after the initial load', (method) => {
    expect(decide('interactive', { ...get(), method })).toEqual({ allow: true, rule: 'safe-method' });
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('blocks %s after the initial load', (method) => {
    expect(decide('interactive', { ...post('{}', 'https://shop.example/cart'), method })).toEqual({
      allow: false,
      rule: 'network-guard',
      reason: `${method} requests are not sent after the initial load`,
    });
  });

  it('blocks a main-frame navigation after the initial load, even with GET', () => {
    expect(
      decide('search', { ...get('https://shop.example/results?q=x'), mainFrameNavigation: true }),
    ).toEqual({
      allow: false,
      rule: 'navigation-guard',
      reason: 'the page tried to navigate away after the initial load',
    });
  });
});

describe('GraphQL queries', () => {
  it.each([
    ['a named query', 'query Product($id: ID!) { product(id: $id) { name } }'],
    ['a bare selection set', '{ viewer { login } }'],
    ['a query with fragments', 'query { a { ...F } } fragment F on A { b }'],
    ['a default value with braces', 'query Q($f: In = {a: 1}) @live(if: true) { x }'],
    ['the word mutation in a string or comment', 'query { search(q: "mutation") { id } } # mutation'],
  ])('allows %s', (_, query) => {
    expect(decide('interactive', post(gql(query)))).toEqual({ allow: true, rule: 'graphql-query' });
  });

  it.each([
    ['a mutation', 'mutation { addToCart(id: 1) { id } }'],
    ['a subscription', 'subscription { price { amount } }'],
    ['a query next to a mutation', 'query A { a } mutation B { delete(id: 1) }'],
    ['only a fragment', 'fragment F on A { b }'],
    ['unbalanced braces', 'query { a } } mutation { b }'],
  ])('blocks %s', (_, query) => {
    expect(decide('interactive', post(gql(query))).allow).toBe(false);
  });

  it('allows a batch only when every operation is a query', () => {
    const batch = (...queries: string[]) => JSON.stringify(queries.map((query) => ({ query })));
    expect(isGraphQLQuery(post(batch('{ a }', 'query { b }')))).toBe(true);
    expect(isGraphQLQuery(post(batch('{ a }', 'mutation { b }')))).toBe(false);
    expect(isGraphQLQuery(post('[]'))).toBe(false);
  });

  it('does not read a body past the size cap, even a valid query', () => {
    const padded = (size: number) => gql(`query { a }${' '.repeat(size)}`);
    const room = MAX_GRAPHQL_BODY - padded(0).length;
    expect(isGraphQLQuery(post(padded(room)))).toBe(true);
    expect(isGraphQLQuery(post(padded(room + 1)))).toBe(false);
  });

  it('blocks bodies it cannot check: persisted queries, non-JSON and non-GraphQL JSON', () => {
    const persisted = JSON.stringify({ extensions: { persistedQuery: { version: 1, sha256Hash: 'abc' } } });
    for (const body of [persisted, 'query { a }', '{"query": {"match": {}}}', undefined]) {
      expect(isGraphQLQuery(post(body))).toBe(false);
    }
  });

  it('reads the top-level definition keywords', () => {
    expect(definitionKeywords('query A { a } fragment F on T { b } mutation { c }')).toEqual([
      'query',
      'fragment',
      'mutation',
    ]);
    expect(definitionKeywords('{ a ')).toBeUndefined();
  });
});

describe('search endpoints (ADR-0011)', () => {
  const algolia = (host: string, path: string) => post('{"params":"query=help"}', `https://${host}${path}`);

  it.each([
    ['latency-dsn.algolia.net', '/1/indexes/products/query'],
    ['latency.algolia.net', '/1/indexes/*/queries'],
    ['latency-2.algolianet.com', '/1/indexes/docs_en/query'],
  ])('allows the read-only endpoint on %s%s while a search scenario types', (host, path) => {
    expect(decide('search', algolia(host, path))).toEqual({ allow: true, rule: 'search-endpoint' });
  });

  it('blocks the same endpoint outside a search scenario', () => {
    expect(decide('interactive', algolia('latency-dsn.algolia.net', '/1/indexes/products/query')).allow).toBe(
      false,
    );
  });

  it.each([
    ['latency-dsn.algolia.net', '/1/indexes/products/batch'],
    ['latency-dsn.algolia.net', '/1/indexes/products'],
    ['latency-4.algolianet.com', '/1/indexes/products/query'],
    ['algolia.net.evil.example', '/1/indexes/products/query'],
  ])('blocks %s%s, which is not a documented read-only endpoint', (host, path) => {
    expect(decide('search', algolia(host, path)).allow).toBe(false);
  });

  it('requires HTTPS', () => {
    expect(decide('search', post('{}', 'http://latency-dsn.algolia.net/1/indexes/p/query')).allow).toBe(
      false,
    );
  });
});
