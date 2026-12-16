/**
 * The fixture site (docs/ROADMAP.md, stage 4): synthetic pages with known
 * defects, traps and page types, served locally for golden tests. It is test
 * support and is left out of the built engine.
 *
 * Besides the pages in fixtures/site, it answers a few endpoints and records
 * every request it receives, so a test can prove that a guarded request never
 * left the browser. Every response is `no-store` and uncompressed unless
 * HEADERS says otherwise for its path, `?delay=ms` holds any answer back,
 * and a path under `/drop/` gets no answer: the connection closes, as when a
 * server crashes. The API paths in API_PATHS answer JSON, with the status in
 * `?status=`, after `?ms=` milliseconds, or as HTML under a JSON type with
 * `?html=1`; any other path under `/api/` is a 404, like a missing file.
 * `/img/made.png` makes a PNG of the size and kind a page asks for (png.ts).
 */
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { makePng } from './png.ts';

const ROOT = new URL('../../../../fixtures/site/', import.meta.url);

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

export interface Hit {
  method: string;
  /** Path and query string. */
  path: string;
}

interface Reply {
  status: number;
  type: string;
  body: string | Buffer;
  headers?: Record<string, string>;
}

const json = (value: unknown, status = 200): Reply => ({
  status,
  type: 'application/json',
  body: JSON.stringify(value),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The network pages' API, by path prefix. */
const API_PATHS = [
  '/api/products/',
  '/api/cart',
  '/api/recommendations',
  '/api/stock',
  '/api/me',
  '/api/stories',
];

/** An API path: JSON by default, shaped by the query (see the module comment). */
async function api(url: URL): Promise<Reply> {
  await sleep(Number(url.searchParams.get('ms') ?? 0));
  const status = Number(url.searchParams.get('status') ?? 200);
  if (url.searchParams.has('html')) {
    return {
      status,
      type: 'application/json',
      body: '<!doctype html><title>Error</title><p>Upstream error</p>',
    };
  }
  return json(
    status < 400 ? { ok: true } : { error: 'Internal error', trace: 'contact admin@example.com' },
    status,
  );
}

/** The pages of one network scenario: compressed, so only what they test shows. */
const COMPRESSED = { 'content-encoding': 'gzip' };
const CLEAN_ASSET = { 'cache-control': 'public, max-age=31536000, immutable', 'content-encoding': 'gzip' };

/**
 * Headers by path, over the defaults: the network pages' delivery and
 * security headers. `content-encoding: gzip` also compresses the body.
 */
const HEADERS: Readonly<Record<string, Record<string, string>>> = {
  '/network-clean.html': {
    'cache-control': 'no-cache',
    'content-encoding': 'gzip',
    'content-security-policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'cross-origin-opener-policy': 'same-origin',
  },
  '/network-api.html': COMPRESSED,
  '/network-privacy.html': COMPRESSED,
  '/network-search.html': COMPRESSED,
  '/network-lazy.html': COMPRESSED,
  '/network-third-party.html': COMPRESSED,
  '/assets/app.3f9a1c7e.js': CLEAN_ASSET,
  '/assets/site.8b2d4e6f.css': CLEAN_ASSET,
  '/network-defects.html': { server: 'Apache/2.4.41 (Ubuntu)', 'x-powered-by': 'PHP/7.4.3' },
  '/assets/vendor.5c7d9e1a.js': { 'cache-control': 'no-store', 'content-encoding': 'gzip' },
  '/api/cookie': {
    'set-cookie': 'session=fixture-secret; HttpOnly',
    'cache-control': 'private, max-age=60',
    etag: '"v1"',
  },
};

/** Endpoints by path; everything else is a file under fixtures/site. */
/** The state of the overloaded endpoints, shared by the site's requests. */
let queue = Promise.resolve();
let busy = 0;

const ENDPOINTS: Readonly<Record<string, (url: URL) => Promise<Reply>>> = {
  '/api/echo': () => Promise.resolve(json({ ok: true })),
  '/api/cookie': () => Promise.resolve(json({ ok: true })),
  /** `?errors=1` answers 200 with errors, as GraphQL servers do for a failed field. */
  '/graphql': (url) =>
    Promise.resolve(
      json(
        url.searchParams.has('errors')
          ? { data: null, errors: [{ message: 'Cart is unavailable' }] }
          : { data: {} },
      ),
    ),
  /** A tracking pixel that sets the cookie named in `?name=`: a third-party cookie when asked from another host. */
  '/track': (url) =>
    Promise.resolve({
      status: 200,
      type: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      headers: {
        'set-cookie': `${url.searchParams.get('name') ?? 'id'}=fixture; SameSite=None; Secure; Path=/; Max-Age=86400`,
      },
    }),
  /**
   * Search suggestions. Unless `?steady`, the fourth character fails and the
   * sixth is slow, as an overloaded suggestions service would be.
   */
  '/api/suggest': async (url) => {
    const length = (url.searchParams.get('q') ?? '').length;
    const steady = url.searchParams.has('steady');
    if (!steady && length === 6) await sleep(1_100);
    if (!steady && length === 4) return json({ error: 'Search unavailable' }, 503);
    return json({ suggestions: ['one', 'two'] });
  },
  /** A redirect to `to`, a path on this site. */
  '/go': (url) =>
    Promise.resolve({
      status: 302,
      type: 'text/plain',
      body: '',
      headers: { location: url.searchParams.get('to') ?? '/' },
    }),
  /** A PNG of `?w=` by `?h=` pixels, `?kind=noise` (heavy) or `gradient` (light), made on request. */
  '/img/made.png': (url) =>
    Promise.resolve({
      status: 200,
      type: 'image/png',
      body: makePng({
        width: Number(url.searchParams.get('w') ?? 100),
        height: Number(url.searchParams.get('h') ?? 100),
        kind: url.searchParams.get('kind') === 'gradient' ? 'gradient' : 'noise',
        seed: Number(url.searchParams.get('seed') ?? 1),
      }),
    }),
  '/api/slow': async (url) => {
    await new Promise((resolve) => setTimeout(resolve, Number(url.searchParams.get('ms') ?? 100)));
    return json({ ok: true });
  },
  // A server that handles one request at a time: its latency grows with every concurrent visitor.
  '/api/queue': (url) => {
    const ms = Number(url.searchParams.get('ms') ?? 20);
    const turn = queue.then(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    queue = turn;
    return turn.then(() => json({ ok: true }));
  },
  // A server that answers 503 past `max` requests at once, as an overloaded pool would.
  '/api/busy': async (url) => {
    if (busy >= Number(url.searchParams.get('max') ?? 2)) return json({ error: 'busy' }, 503);
    busy++;
    await new Promise((resolve) => setTimeout(resolve, Number(url.searchParams.get('ms') ?? 20)));
    busy--;
    return json({ ok: true });
  },
};

/** A file, with the status in `?status=` when a page must look like an error or a block. */
async function serveFile(pathname: string, status: number): Promise<Reply> {
  const file = new URL(`.${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`, ROOT);
  if (!file.href.startsWith(ROOT.href)) return json({ error: 'outside the fixture site' }, 403);
  try {
    const type = CONTENT_TYPES[extname(file.pathname)] ?? 'application/octet-stream';
    return { status, type, body: await readFile(file) };
  } catch {
    return json({ error: 'not found' }, 404);
  }
}

export class FixtureSite {
  readonly #server: http.Server;
  readonly #hits: Hit[] = [];

  private constructor() {
    this.#server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://fixture.local');
      this.#hits.push({ method: req.method ?? 'GET', path: `${url.pathname}${url.search}` });
      if (url.pathname.startsWith('/drop/')) {
        req.socket.destroy();
        return;
      }
      const endpoint =
        ENDPOINTS[url.pathname] ?? (API_PATHS.some((p) => url.pathname.startsWith(p)) ? api : undefined);
      const status = Number(url.searchParams.get('status') ?? 200);
      const delay = Number(url.searchParams.get('delay') ?? 0);
      void new Promise((resolve) => setTimeout(resolve, delay))
        .then(() => (endpoint ? endpoint(url) : serveFile(url.pathname, status)))
        .then(({ status, type, body, headers }) => {
          // `?retry-after=N` adds the header, so a page can ask the tool to slow down (ADR-0018).
          const retryAfter = url.searchParams.get('retry-after');
          const all: Record<string, string> = {
            'content-type': type,
            'cache-control': 'no-store',
            ...(retryAfter === null ? {} : { 'retry-after': retryAfter }),
            ...headers,
            ...HEADERS[url.pathname],
          };
          const gzip = all['content-encoding'] === 'gzip';
          res.writeHead(status, all).end(gzip ? gzipSync(body) : body);
        });
    });
  }

  static async start(): Promise<FixtureSite> {
    const site = new FixtureSite();
    await new Promise<void>((resolve) => site.#server.listen(0, '127.0.0.1', resolve));
    return site;
  }

  /** The site's origin, such as `http://127.0.0.1:50123`. */
  get origin(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
  }

  url(path: string): string {
    return new URL(path, this.origin).href;
  }

  /** Every request received so far, in order. */
  get hits(): readonly Hit[] {
    return this.#hits;
  }

  async close(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise<void>((resolve) =>
      this.#server.close(() => {
        resolve();
      }),
    );
  }
}
