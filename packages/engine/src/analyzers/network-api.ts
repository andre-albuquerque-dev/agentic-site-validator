/**
 * The network agent's API analyzers (docs/CHECKS.md, Network; skill
 * network-triage): the page's `fetch` and XHR calls, grouped by endpoint and
 * reported once each. A call that got no answer at all stays with
 * `network.requests-complete`; one whose answer was an error status, GraphQL
 * errors behind a 200, or JSON that does not parse, is `network.api-errors`'s.
 */
import { requireCheck } from '../checks/catalog.ts';
import { withoutQuery } from '../core/urls.ts';
import type { CaptureData, CapturedRequest } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { excused, statusMeaning } from './network-load.ts';
import { conclude, inconclusive, notApplicable, note, obstructed, type Problem } from './conclude.ts';
import { isApiCall, KEEP_ALL, median, partyOf, request, type Leave } from './network-shared.ts';

const checks = {
  errors: requireCheck('network.api-errors'),
  latency: requireCheck('network.api-latency'),
};

/** Past this, a call interrupts the visitor's flow of thought (Nielsen Norman Group). */
export const SLOW_CALL_MS = 1_000;

/**
 * A path segment that names one record rather than the endpoint: a number, a
 * UUID, a long hexadecimal hash, a long token with digits, or a value the
 * redaction masked.
 */
const ID_SEGMENT =
  /^(?:\d+|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}|[\da-f]{16,}|(?=[^/]*\d)[\w-]{20,}|\[REDACTED:[^\]]+\])$/i;

/**
 * The endpoint a call belongs to: its method, origin and path, with record
 * IDs replaced by `:id`, and a GraphQL call's operation, as network-triage
 * groups them.
 */
export function endpointOf(r: CapturedRequest): string {
  const [, origin = '', path = '/'] = /^([a-z][a-z\d+.-]*:\/\/[^/]*)(.*)$/i.exec(withoutQuery(r.url)) ?? [];
  const normalized = (path || '/')
    .split('/')
    .map((segment) => (ID_SEGMENT.test(segment) ? ':id' : segment))
    .join('/');
  const operation = r.api?.graphql?.operation;
  return `${r.method} ${origin}${normalized}${operation ? ` (${operation})` : ''}`;
}

type ApiFailure = 'status' | 'graphql' | 'json';

/** How an answered call failed, if it did; a 401 to a script's call is no failure (network-triage). */
export function apiFailure(r: CapturedRequest): ApiFailure | undefined {
  if (r.status !== undefined && r.status >= 400 && !excused(r)) return 'status';
  if (r.api?.graphqlErrors) return 'graphql';
  if (r.api?.invalidJson) return 'json';
  return undefined;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/** The page's answered API calls, except those `leave` gives to a more specific check. */
function answeredCalls(capture: CaptureData, leave: Leave): CapturedRequest[] {
  return capture.requests.filter((r, i) => isApiCall(r) && r.status !== undefined && !leave(r, i));
}

const NO_CALLS = 'the page made no fetch or XHR call that got an answer while it loaded';

const FAILURES: Readonly<
  Record<ApiFailure, (calls: CapturedRequest[], first: CapturedRequest) => Omit<Problem, 'evidence'>>
> = {
  status: (calls, first) => ({
    title: 'API endpoint answers with an error status',
    description: `${statusList(calls)}. ${statusMeaning(first.status ?? 0).says}`,
    recommendation: statusMeaning(first.status ?? 0).fix,
  }),
  graphql: (calls, first) => ({
    title: 'GraphQL operation returns errors',
    description: `The server answered ${String(first.status)} with ${String(first.api?.graphqlErrors ?? 0)} error(s) in the response's errors list, on ${countOf(calls)}: a failure behind a success status (GraphQL specification, section 7.1.2). What the page builds from this operation is missing or partial.`,
    recommendation: 'Fix the resolver errors the response lists; the server logs have their causes.',
  }),
  json: (calls) => ({
    title: 'API endpoint returns JSON that does not parse',
    description: `The response is declared JSON but does not parse (RFC 8259), on ${countOf(calls)}: often an HTML error page served under a JSON type. The page's code that reads it fails.`,
    recommendation: 'Make the endpoint answer valid JSON, with an error object and status when it fails.',
  }),
};

const countOf = (calls: readonly CapturedRequest[]) =>
  calls.length === 1 ? 'its one call' : `all ${String(calls.length)} of its calls`;

function statusList(calls: readonly CapturedRequest[]): string {
  const statuses = [...new Set(calls.map((r) => r.status))].join(', ');
  return `${String(calls.length)} call(s) answered ${statuses}`;
}

/** `network.api-errors`: endpoints whose calls answer an error status, GraphQL errors or JSON that does not parse. */
export function analyzeApiErrors(capture: CaptureData, leave: Leave = KEEP_ALL): Analysis {
  const check = checks.errors;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const calls = answeredCalls(capture, leave);
  if (calls.length === 0) return notApplicable(check, capture, NO_CALLS);
  const party = partyOf(capture);
  const failing = calls.flatMap((r) => {
    const failure = apiFailure(r);
    return failure ? [{ r, failure }] : [];
  });
  const groups = groupBy(failing, ({ r, failure }) => `${failure} ${endpointOf(r)}`);
  const problems = [...groups.values()].flatMap((group): Problem[] => {
    const [head] = group;
    if (!head) return [];
    const { r: first, failure } = head;
    const { title, description, recommendation } = FAILURES[failure](
      group.map(({ r }) => r),
      first,
    );
    const thirdParty = party(first.url) === 'third';
    return [
      {
        title: `${title}: ${endpointOf(first)}`,
        description: `${description}${thirdParty ? ' The endpoint is a third party.' : ''}`,
        recommendation,
        evidence: [
          request(first),
          ...(first.api?.snippet ? [note(`The body starts: ${first.api.snippet}`)] : []),
        ],
        ...(thirdParty ? { severity: 'minor' as const } : {}),
      },
    ];
  });
  return conclude(check, capture, {
    value: groups.size,
    problems,
    measurements: [
      { name: 'API calls', value: calls.length, unit: 'count' },
      { name: 'API endpoints', value: new Set(calls.map(endpointOf)).size, unit: 'count' },
      { name: 'failed API calls', value: failing.length, unit: 'count' },
    ],
  });
}

/** `network.api-latency`: endpoints whose slowest call took more than a second. */
export function analyzeApiLatency(capture: CaptureData): Analysis {
  const check = checks.latency;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const calls = answeredCalls(capture, KEEP_ALL);
  if (calls.length === 0) return notApplicable(check, capture, NO_CALLS);
  const timed = calls.filter(
    (r): r is CapturedRequest & { durationMs: number } => r.durationMs !== undefined,
  );
  if (timed.length === 0) {
    return inconclusive(check, capture, "the browser reported no timing for the page's API calls");
  }
  return conclude(check, capture, {
    value: Math.round(Math.max(...timed.map((r) => r.durationMs))),
    problems: slowEndpoints(timed, {
      title: 'API endpoint is slow',
      what: 'call',
      fix: 'Speed up this endpoint or cache its answer, and show the content it feeds without waiting for it.',
    }),
    measurements: [
      { name: 'median API call', value: Math.round(median(timed.map((r) => r.durationMs))), unit: 'ms' },
    ],
  });
}

/** The endpoints whose slowest call took more than SLOW_CALL_MS, slowest first. */
export function slowEndpoints(
  timed: readonly (CapturedRequest & { durationMs: number })[],
  { title, what, fix }: { title: string; what: string; fix: string },
): Problem[] {
  return [...groupBy(timed, endpointOf).entries()]
    .map(([endpoint, calls]) => ({ endpoint, calls, slowest: Math.max(...calls.map((r) => r.durationMs)) }))
    .filter(({ slowest }) => slowest > SLOW_CALL_MS)
    .sort((a, b) => b.slowest - a.slowest)
    .flatMap(({ endpoint, calls, slowest }) => {
      const worst = calls.find((r) => r.durationMs === slowest);
      if (!worst) return [];
      const middle = Math.round(median(calls.map((r) => r.durationMs)));
      return [
        {
          title: `${title}: ${endpoint}`,
          description: `Its slowest ${what} took ${String(Math.round(slowest))} ms (median ${String(middle)} ms over ${String(calls.length)}). Past 1 s the visitor's flow of thought is interrupted (Nielsen Norman Group). Lab time on the test machine.`,
          recommendation: fix,
          evidence: [request(worst)],
        },
      ];
    });
}
