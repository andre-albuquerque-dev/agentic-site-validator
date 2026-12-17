/**
 * Proof that the user controls the target, before any load test (ADR-0004):
 *
 * - a local target: every address of the host is a loopback address, and the
 *   user allowed local targets;
 * - a verified origin: the file `https://<origin>/agentic-site-validator-<token>.txt`
 *   holds the token, fetched over HTTPS from the address the check approved,
 *   without following a redirect.
 *
 * A verification is valid for 24 hours, and the load test checks it again
 * right before it starts. The addresses it returns are the ones the load test
 * connects to, so a DNS change between the check and the load cannot point the
 * load at another server (ADR-0016).
 */
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { TOOL_TAG } from '../browser/browser-pool.ts';
import { errorMessage } from '../core/errors.ts';
import type { OwnershipMethod } from '../schemas/load.ts';
import { pinnedLookup } from './egress-proxy.ts';
import { checkAddress, type AddressVerdict } from './public-address.ts';
import { ensurePublicHost, type Lookup } from './url-intake.ts';

/** How long a verification stays valid (ADR-0004). */
export const OWNERSHIP_VALIDITY_MS = 24 * 60 * 60_000;
/** How long the ownership file gets to answer. */
export const PROOF_TIMEOUT_MS = 10_000;
/** The ownership file holds a 32-character token: anything much longer is not it. */
export const PROOF_MAX_BYTES = 1_024;

const TOKEN = /^[0-9a-f]{32}$/;

/** A new 128-bit token for one origin, as 32 hexadecimal characters. */
export function createOwnershipToken(): string {
  return randomBytes(16).toString('hex');
}

/** Where the user publishes the token. */
export function proofUrl(origin: string, token: string): URL {
  return new URL(`/agentic-site-validator-${token}.txt`, origin);
}

export interface Ownership {
  method: OwnershipMethod;
  /** The page's origin: the load test sends requests only there. */
  origin: string;
  /** The addresses the check approved; the load connects to these. */
  addresses: string[];
  verifiedAt: number;
}

export interface ProofResponse {
  status: number;
  body: string;
}

/** Fetches the ownership file from one approved address; injectable for tests. */
export type FetchProof = (
  url: URL,
  request: { addresses: string[]; signal: AbortSignal },
) => Promise<ProofResponse>;

export interface OwnershipRequest {
  url: URL;
  token: string | undefined;
  allowLocal: boolean;
}

export interface OwnershipDependencies {
  lookup?: Lookup | undefined;
  fetchProof?: FetchProof | undefined;
  now?: () => number;
  signal?: AbortSignal | undefined;
}

const isLoopback = (address: string) => ipaddr.process(address).range() === 'loopback';

/** Verifies that the user controls the page's origin, or says why not. */
export async function verifyOwnership(
  { url, token, allowLocal }: OwnershipRequest,
  dependencies: OwnershipDependencies = {},
): Promise<Ownership | { reason: string }> {
  const now = dependencies.now ?? Date.now;
  const addresses = await resolve(url, dependencies.lookup);
  if ('reason' in addresses) return addresses;
  const found = { origin: url.origin, addresses };
  if (addresses.every(isLoopback)) {
    return allowLocal
      ? { method: 'local', ...found, verifiedAt: now() }
      : { reason: 'the target is local, and local targets are not allowed' };
  }
  const problem =
    addressProblem(addresses) ??
    proofProblem(url, token) ??
    (await fileProblem(url, token ?? '', addresses, dependencies));
  return problem ? { reason: problem } : { method: 'file', ...found, verifiedAt: now() };
}

/** The host's addresses, local ones included: the caller decides what each may take. */
async function resolve(url: URL, lookup: Lookup | undefined): Promise<string[] | { reason: string }> {
  try {
    return await ensurePublicHost(url, { allowLocal: true, ...(lookup ? { lookup } : {}) });
  } catch (error) {
    return { reason: errorMessage(error) };
  }
}

/** Why an address that is neither loopback nor public takes no load. */
function addressProblem(addresses: readonly string[]): string | undefined {
  const refused = addresses
    .map(checkAddress)
    .find((verdict): verdict is AddressVerdict & { public: false } => !verdict.public);
  return refused && `only a loopback address or a public, verified origin takes load: ${refused.reason}`;
}

/** Fetches the ownership file and says what is wrong with it, if anything. */
async function fileProblem(
  url: URL,
  token: string,
  addresses: string[],
  { fetchProof = fetchOverHttps, signal }: OwnershipDependencies,
): Promise<string | undefined> {
  const proof = proofUrl(url.origin, token);
  try {
    const timeout = AbortSignal.timeout(PROOF_TIMEOUT_MS);
    const response = await fetchProof(proof, {
      addresses,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const wrong = responseProblem(response, token);
    return wrong && `${proof.href} ${wrong}`;
  } catch (error) {
    return `${proof.href} could not be fetched: ${errorMessage(error)}`;
  }
}

function proofProblem(url: URL, token: string | undefined): string | undefined {
  if (token === undefined) return 'the origin is not verified: no ownership token was given (ADR-0004)';
  if (!TOKEN.test(token)) return 'the ownership token is not 32 hexadecimal characters';
  if (url.protocol !== 'https:')
    return 'ownership is proven over HTTPS, and the page is not served over HTTPS';
  return undefined;
}

function responseProblem({ status, body }: ProofResponse, token: string): string | undefined {
  if (status >= 300 && status < 400) return `redirected (${String(status)}); redirects are not followed`;
  if (status !== 200) return `answered ${String(status)}`;
  if (body.trim() !== token) return 'does not contain the token';
  return undefined;
}

/** Whether a verification is still valid (ADR-0004: 24 hours). */
export function isFresh({ verifiedAt }: Pick<Ownership, 'verifiedAt'>, now: number): boolean {
  return now - verifiedAt <= OWNERSHIP_VALIDITY_MS;
}

/**
 * GET to the approved addresses only, with the tool's tag, reading at most
 * PROOF_MAX_BYTES and following no redirect. The client is HTTPS in a run;
 * tests pass HTTP to serve the file locally.
 */
export function fetchProofOver(client: Pick<typeof https, 'get'>): FetchProof {
  return (url, { addresses, signal }) =>
    new Promise((resolve, reject) => {
      const request = client.get(
        url,
        { lookup: pinnedLookup(addresses), signal, headers: { 'user-agent': TOOL_TAG } },
        (response) => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', (chunk: string) => {
            body += chunk;
            if (body.length <= PROOF_MAX_BYTES) return;
            // Settle first: the rest of the response may already be read, and its end would resolve.
            reject(new Error('the file is too large'));
            request.destroy();
          });
          response.on('end', () => {
            resolve({ status: response.statusCode ?? 0, body });
          });
          response.on('error', reject);
        },
      );
      request.on('error', reject);
    });
}

const fetchOverHttps = fetchProofOver(https);
