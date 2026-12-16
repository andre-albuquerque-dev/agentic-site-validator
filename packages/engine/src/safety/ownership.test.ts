/**
 * Ownership before a load test (ADR-0004): a loopback target with local
 * targets allowed, or the token file on the HTTPS origin, fetched from the
 * approved addresses without following a redirect. DNS and the fetch are
 * faked: no network.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TOOL_TAG } from '../browser/browser-pool.ts';
import {
  createOwnershipToken,
  fetchProofOver,
  isFresh,
  OWNERSHIP_VALIDITY_MS,
  proofUrl,
  verifyOwnership,
  type FetchProof,
  type ProofResponse,
} from './ownership.ts';
import type { Lookup } from './url-intake.ts';

const TOKEN = '0123456789abcdef0123456789abcdef';
const PUBLIC = '93.184.215.14';

const lookup: Lookup = (host) => {
  const table: Record<string, string[]> = {
    'shop.example': [PUBLIC],
    localhost: ['127.0.0.1', '::1'],
    'intranet.example': ['10.0.0.5'],
    'mixed.example': [PUBLIC, '127.0.0.1'],
  };
  const found = table[host];
  return found ? Promise.resolve(found) : Promise.reject(new Error('ENOTFOUND'));
};

const answering = (response: ProofResponse) => vi.fn<FetchProof>(() => Promise.resolve(response));

const verify = (url: string, token: string | undefined, fetchProof: FetchProof, allowLocal = false) =>
  verifyOwnership({ url: new URL(url), token, allowLocal }, { lookup, fetchProof, now: () => 1_000 });

describe('verifyOwnership', () => {
  it('verifies a public origin whose file holds the token, fetched from the approved address', async () => {
    const fetchProof = answering({ status: 200, body: `${TOKEN}\n` });
    expect(await verify('https://shop.example/page?x=1', TOKEN, fetchProof)).toEqual({
      method: 'file',
      origin: 'https://shop.example',
      addresses: [PUBLIC],
      verifiedAt: 1_000,
    });
    const [url, request] = fetchProof.mock.calls[0] ?? [];
    expect(url?.href).toBe(`https://shop.example/agentic-site-validator-${TOKEN}.txt`);
    expect(request?.addresses).toEqual([PUBLIC]);
  });

  it('refuses a remote target without a token, and fetches nothing', async () => {
    const fetchProof = answering({ status: 200, body: TOKEN });
    expect(await verify('https://shop.example/', undefined, fetchProof)).toEqual({
      reason: 'the origin is not verified: no ownership token was given (ADR-0004)',
    });
    expect(fetchProof).not.toHaveBeenCalled();
  });

  it.each([
    ['a malformed token', 'https://shop.example/', 'NOT-A-TOKEN', 'is not 32 hexadecimal characters'],
    ['a page not served over HTTPS', 'http://shop.example/', TOKEN, 'proven over HTTPS'],
  ])('refuses %s before fetching', async (_, url, token, reason) => {
    const fetchProof = answering({ status: 200, body: TOKEN });
    expect(await verify(url, token, fetchProof)).toEqual({
      reason: expect.stringContaining(reason) as string,
    });
    expect(fetchProof).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 300, body: '' }, 'redirected (300); redirects are not followed'],
    [{ status: 301, body: '' }, 'redirected (301); redirects are not followed'],
    [{ status: 400, body: 'bad request' }, 'answered 400'],
    [{ status: 200, body: 'ffffffffffffffffffffffffffffffff' }, 'does not contain the token'],
  ])('refuses a file that answers %o', async (response, reason) => {
    expect(await verify('https://shop.example/', TOKEN, answering(response))).toEqual({
      reason: `https://shop.example/agentic-site-validator-${TOKEN}.txt ${reason}`,
    });
  });

  it('refuses when the file cannot be fetched', async () => {
    const failing = vi.fn<FetchProof>(() => Promise.reject(new Error('connect ECONNREFUSED')));
    expect(await verify('https://shop.example/', TOKEN, failing)).toEqual({
      reason: expect.stringContaining('could not be fetched: connect ECONNREFUSED') as string,
    });
  });

  it('takes a loopback target only when local targets are allowed, with no file', async () => {
    const fetchProof = answering({ status: 200, body: TOKEN });
    expect(await verify('http://localhost:8080/', undefined, fetchProof, true)).toEqual({
      method: 'local',
      origin: 'http://localhost:8080',
      addresses: ['127.0.0.1', '::1'],
      verifiedAt: 1_000,
    });
    expect(await verify('http://localhost:8080/', undefined, fetchProof)).toEqual({
      reason: 'the target is local, and local targets are not allowed',
    });
    expect(fetchProof).not.toHaveBeenCalled();
  });

  it.each([
    ['a private address, even with local targets allowed', 'https://intranet.example/', '10.0.0.5'],
    ['a host whose addresses mix public and loopback', 'https://mixed.example/', '127.0.0.1'],
  ])('refuses %s', async (_, url, address) => {
    const fetchProof = answering({ status: 200, body: TOKEN });
    expect(await verify(url, TOKEN, fetchProof, true)).toEqual({
      reason: expect.stringContaining(`takes load: ${address}`) as string,
    });
    expect(fetchProof).not.toHaveBeenCalled();
  });

  it('refuses a host that does not resolve', async () => {
    expect(await verify('https://nowhere.example/', TOKEN, answering({ status: 200, body: TOKEN }))).toEqual({
      reason: 'nowhere.example could not be resolved',
    });
  });
});

describe('tokens and validity', () => {
  it('creates 128-bit tokens, a new one each time', () => {
    const [a, b] = [createOwnershipToken(), createOwnershipToken()];
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
    expect(proofUrl('https://shop.example:8443', a).href).toBe(
      `https://shop.example:8443/agentic-site-validator-${a}.txt`,
    );
  });

  it('keeps a verification valid for 24 hours', () => {
    expect(isFresh({ verifiedAt: 0 }, OWNERSHIP_VALIDITY_MS)).toBe(true);
    expect(isFresh({ verifiedAt: 0 }, OWNERSHIP_VALIDITY_MS + 1)).toBe(false);
  });
});

describe('fetching the ownership file', () => {
  const agents: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    agents.push(req.headers['user-agent']);
    if (req.url === '/moved') res.writeHead(301, { location: '/file' }).end();
    else if (req.url === '/large') res.end('x'.repeat(10_000));
    else res.end(TOKEN);
  });
  let port = 0;
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(
    () =>
      new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      ),
  );

  const fetchProof = fetchProofOver(http);
  // The host has no DNS entry: only the approved address can answer for it.
  const get = (path: string) =>
    fetchProof(new URL(`http://proof.invalid:${String(port)}${path}`), {
      addresses: ['127.0.0.1'],
      signal: AbortSignal.timeout(5_000),
    });

  it('connects to the approved address, named by the tool', async () => {
    expect(await get('/file')).toEqual({ status: 200, body: TOKEN });
    expect(agents.at(-1)).toBe(TOOL_TAG);
  });

  it('does not follow a redirect', async () => {
    expect(await get('/moved')).toEqual({ status: 301, body: '' });
  });

  it('stops reading a file far larger than a token', async () => {
    await expect(get('/large')).rejects.toThrow('the file is too large');
  });
});
