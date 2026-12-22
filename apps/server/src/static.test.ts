import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { Runs } from './runs.ts';
import { acceptsGzip } from './delivery.ts';
import { CONTENT_SECURITY_POLICY, resolveInside } from './static.ts';
import { ReportStore } from './store.ts';
import { scriptedRun } from './testing.ts';

const PORT = 5170;
const BIG = `console.log(${JSON.stringify('x'.repeat(3000))});`;
const headers = { host: `127.0.0.1:${PORT}` };
let dir: string;
let app: FastifyInstance;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asv-web-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>app</title>');
  await writeFile(join(dir, 'assets', 'app.js'), 'console.log(1)');
  await writeFile(join(dir, 'assets', 'big-B9Ok3Ar4.js'), BIG);
  await writeFile(join(dir, '..', 'secret.txt'), 'outside').catch(() => undefined);
  const store = new ReportStore({ dir: join(dir, 'runs'), retentionDays: 30, quotaBytes: 2 ** 20 });
  app = buildApp({
    runs: new Runs(scriptedRun().execute, () => Promise.resolve()),
    store,
    port: PORT,
    webDir: dir,
    allowLocal: true,
  });
});
afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('the UI from the same server', () => {
  it('serves files with their type, and the index for any other path', async () => {
    const js = await app.inject({ method: 'GET', url: '/assets/app.js', headers });
    expect(js.headers['content-type']).toContain('text/javascript');
    const deep = await app.inject({ method: 'GET', url: '/reports/x', headers });
    expect(deep.body).toContain('<title>app</title>');
    expect(deep.headers['content-security-policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(deep.headers['x-content-type-options']).toBe('nosniff');
  });

  it('keeps unknown API paths as errors, and tells the UI what the server allows', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/nothing', headers })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/config', headers })).json()).toEqual({
      allowLocal: true,
      claude: false,
    });
  });

  it('never serves a file outside its folder', async () => {
    for (const url of ['/..%2Fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2F..%2Fsecret.txt', '/%00']) {
      const response = await app.inject({ method: 'GET', url, headers });
      expect(response.body).not.toContain('outside');
    }
  });
});

describe('resolveInside', () => {
  it('resolves inside the root and refuses what leaves it', () => {
    const root = join(tmpdir(), 'ui');
    expect(resolveInside(root, '/a/b.js')).toBe(join(root, 'a', 'b.js'));
    expect(resolveInside(root, '/../x')).toBeUndefined();
    expect(resolveInside(root, '/%2e%2e/x')).toBeUndefined();
    expect(resolveInside(root, '/%E0%A4%A')).toBeUndefined();
    expect(resolveInside(root, '/a%00b')).toBeUndefined();
    // A sibling folder whose name starts with the root's is still outside it.
    expect(resolveInside(root, '/../ui-other/x')).toBeUndefined();
    expect(resolveInside(root, '/a/b.js?v=1')).toBe(join(root, 'a', 'b.js'));
  });
});

describe('delivery', () => {
  it('gzips text over 1 KB when the browser accepts it, and caches hashed assets for a year', async () => {
    const zipped = await app.inject({
      method: 'GET',
      url: '/assets/big-B9Ok3Ar4.js',
      headers: { ...headers, 'accept-encoding': 'br, gzip;q=0.8' },
    });
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(zipped.rawPayload).toString()).toBe(BIG);
    expect(zipped.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(zipped.headers.vary).toBe('accept-encoding');
    const plain = await app.inject({ method: 'GET', url: '/assets/big-B9Ok3Ar4.js', headers });
    expect(plain.headers['content-encoding']).toBeUndefined();
    expect(plain.body).toBe(BIG);
    expect(plain.headers.vary).toBe('accept-encoding');
  });

  it('leaves small responses as they are, and never lets the API be cached', async () => {
    const small = await app.inject({
      method: 'GET',
      url: '/assets/app.js',
      headers: { ...headers, 'accept-encoding': 'gzip' },
    });
    expect(small.headers['content-encoding']).toBeUndefined();
    const config = await app.inject({ method: 'GET', url: '/api/config', headers });
    expect(config.headers['cache-control']).toBe('no-store');
  });

  it.each([
    ['gzip', true],
    ['br, gzip;q=0.5', true],
    ['GZIP', true],
    ['gzip;q=0', false],
    ['gzip; q=0.0', false],
    ['deflate, br', false],
    ['x-gzip', false],
    ['', false],
  ])('Accept-Encoding "%s" takes gzip: %s', (header, accepted) => {
    expect(acceptsGzip(header)).toBe(accepted);
  });
});
