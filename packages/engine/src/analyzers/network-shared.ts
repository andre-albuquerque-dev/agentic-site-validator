/**
 * What the network analyzers share about requests: whose request it is, which
 * one is the page itself, and which ones a more specific check reports.
 */
import { hostOf } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';
import type { CaptureData, CapturedRequest } from '../schemas/capture.ts';
import type { Evidence } from '../schemas/contract.ts';

/** Tells the page's own requests from other sites': by registrable domain, as browsers scope cookies. */
export function partyOf(capture: CaptureData): (url: string) => 'first' | 'third' {
  const site = siteOf(hostOf(capture.finalUrl) ?? '');
  return (url) => (siteOf(hostOf(url) ?? '') === site ? 'first' : 'third');
}

/**
 * The request for the main document: the first document request that is not
 * a redirect. Frames come after it, and the page's URL may have changed since
 * through the History API, so the URL alone cannot tell.
 */
export function documentRequest(capture: CaptureData): CapturedRequest | undefined {
  return capture.requests.find(
    (r) => r.resourceType === 'document' && !(r.status !== undefined && r.status >= 300 && r.status < 400),
  );
}

/**
 * Requests another planned check reports, by the request and its index in the
 * capture: a defect is reported once, by the most specific check that runs.
 */
export type Leave = (r: CapturedRequest, index: number) => boolean;

export const KEEP_ALL: Leave = () => false;

/** A script's own call to a server: an API call. */
export const isApiCall = (r: CapturedRequest) => r.resourceType === 'fetch' || r.resourceType === 'xhr';

/**
 * The requests made while the tool scrolled through the page, by index: from
 * the scroll to the consent choice (capture/record.ts marks both).
 */
export function scrollWindow(capture: CaptureData): { from: number; to: number } | undefined {
  const from = capture.marks?.scroll;
  if (from === undefined) return undefined;
  return { from, to: capture.marks?.choice ?? capture.requests.length };
}

/** The same request asked again: reported once. */
export function distinct<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

export const requestLine = (r: CapturedRequest) => `${r.method} ${r.url}`;

/** The median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Kilobytes with one decimal, for descriptions. */
export const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

export function request(r: CapturedRequest): Evidence {
  return {
    kind: 'request',
    method: r.method,
    url: r.url,
    ...(r.status === undefined ? {} : { status: r.status }),
    resourceType: r.resourceType,
  };
}
