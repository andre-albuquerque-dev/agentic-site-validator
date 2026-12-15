/**
 * The fixture site (docs/ROADMAP.md, stage 4): synthetic pages with known
 * defects, traps and page types, served locally for golden tests. It is test
 * support and is left out of the built engine.
 *
 * Besides the pages in fixtures/site, it answers a few endpoints and records
 * every request it receives, so a test can prove that a guarded request never
 * left the browser.
 */
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';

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

/** Endpoints by path; everything else is a file under fixtures/site. */
const ENDPOINTS: Readonly<Record<string, (url: URL) => Promise<Reply>>> = {
  '/api/echo': () => Promise.resolve(json({ ok: true })),
  '/graphql': () => Promise.resolve(json({ data: {} })),
  /** A redirect to `to`, a path on this site. */
  '/go': (url) =>
    Promise.resolve({
      status: 302,
      type: 'text/plain',
      body: '',
      headers: { location: url.searchParams.get('to') ?? '/' },
    }),
  '/api/slow': async (url) => {
    await new Promise((resolve) => setTimeout(resolve, Number(url.searchParams.get('ms') ?? 100)));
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
      const endpoint = ENDPOINTS[url.pathname];
      const status = Number(url.searchParams.get('status') ?? 200);
      void (endpoint ? endpoint(url) : serveFile(url.pathname, status)).then(
        ({ status, type, body, headers }) => {
          // `?retry-after=N` adds the header, so a page can ask the tool to slow down (ADR-0018).
          const retryAfter = url.searchParams.get('retry-after');
          const extra = retryAfter === null ? {} : { 'retry-after': retryAfter };
          res
            .writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra, ...headers })
            .end(body);
        },
      );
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
