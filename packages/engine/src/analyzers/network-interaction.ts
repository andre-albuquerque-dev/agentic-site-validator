/**
 * The network agent's analyzers over the tool's own actions (docs/CHECKS.md,
 * Network): the requests the search made while the executor typed (capture
 * `I`, skill search-testing), and the requests the scroll through the page
 * triggered (capture A, between the scroll and the consent choice). Each
 * reads where the capture marked the action's start (capture/record.ts).
 */
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData, CapturedRequest } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { apiFailure, endpointOf, slowEndpoints } from './network-api.ts';
import { excused, failureOf, isUnanswered, statusMeaning, UNREACHABLE } from './network-load.ts';
import { conclude, inconclusive, notApplicable, obstructed, type Problem } from './conclude.ts';
import { distinct, isApiCall, partyOf, request, requestLine, scrollWindow } from './network-shared.ts';

const checks = {
  search: requireCheck('network.search-requests'),
  debounce: requireCheck('network.search-debounce'),
  searchLatency: requireCheck('network.search-latency'),
  lazy: requireCheck('network.lazy-requests'),
};

// ---------------------------------------------------------------- search

interface Typing {
  term: string;
  /** The search's own calls to a server while the term was typed, cleared and closed. */
  calls: CapturedRequest[];
}

/**
 * What the search did while the executor typed, or why it cannot be judged:
 * nothing was typed, the safety policy blocked every request (ADR-0011), or
 * the search asked the server nothing, as one that answers only on submit.
 */
function typingOf(capture: CaptureData): Typing | { inconclusive: string } | { notApplicable: string } {
  const actions = capture.interactions?.actions ?? [];
  const typed = actions.find((a) => a.action === 'type' && a.outcome === 'done');
  const from = capture.marks?.search;
  if (!typed || from === undefined) return { inconclusive: notTyped(actions) };
  const calls = capture.requests.slice(from).filter(isApiCall);
  if (calls.length > 0 && calls.every((r) => failureOf(r) === 'policy')) {
    return { inconclusive: 'the safety policy blocked every request the search made (ADR-0011)' };
  }
  if (calls.length === 0) {
    return {
      notApplicable:
        'the search made no request while typing: its results may need submission, which the tool never does (ADR-0011)',
    };
  }
  return { term: typed.detail ?? '', calls };
}

function notTyped(actions: NonNullable<CaptureData['interactions']>['actions']): string {
  const refused = actions.find((a) => a.action === 'type');
  return refused
    ? `the executor did not type into the search field: ${refused.reason ?? refused.outcome}`
    : 'no field the executor recognizes as search was found on the page';
}

/** The search's typing, or the result that says why a search check cannot be judged. */
function judgeable(check: Parameters<typeof conclude>[0], capture: CaptureData): Typing | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const typing = typingOf(capture);
  if ('inconclusive' in typing) return inconclusive(check, capture, typing.inconclusive);
  if ('notApplicable' in typing) return notApplicable(check, capture, typing.notApplicable);
  return typing;
}

/** How a request failed to arrive: no answer, or an error status. */
function deliveryFailure(r: CapturedRequest): string | undefined {
  const failure = failureOf(r);
  if (isUnanswered(failure)) return UNREACHABLE[failure].label.toLowerCase();
  if (r.status !== undefined && r.status >= 400 && !excused(r)) return `status ${String(r.status)}`;
  return undefined;
}

/** How a request failed to give its answer: it did not arrive, or its body cannot be used. */
function failedAnswer(r: CapturedRequest): string | undefined {
  const delivery = deliveryFailure(r);
  if (delivery) return delivery;
  const api = apiFailure(r);
  if (api === 'graphql') return 'GraphQL errors';
  if (api === 'json') return 'JSON that does not parse';
  return undefined;
}

/** `network.search-requests`: the search's requests while typing that fail. */
export function analyzeSearchRequests(capture: CaptureData): Analysis {
  const check = checks.search;
  const typing = judgeable(check, capture);
  if ('report' in typing) return typing;
  const failed = typing.calls.flatMap((r) => {
    const how = failedAnswer(r);
    return how ? [{ r, how }] : [];
  });
  const problems = distinct(failed, ({ r }) => endpointOf(r)).map(({ r }): Problem => {
    const same = failed.filter(({ r: other }) => endpointOf(other) === endpointOf(r));
    return {
      title: `Search request fails: ${endpointOf(r)}`,
      description: `${String(same.length)} of the ${String(typing.calls.length)} requests made while typing "${typing.term}" failed (${[...new Set(same.map((f) => f.how))].join(', ')}): the suggestions they feed do not appear.`,
      recommendation:
        r.status === undefined ? 'Make the search service reachable.' : statusMeaning(r.status).fix,
      evidence: same.slice(0, 3).map(({ r: one }) => request(one)),
    };
  });
  return conclude(check, capture, {
    value: failed.length,
    problems,
    measurements: [{ name: 'search requests', value: typing.calls.length, unit: 'count' }],
  });
}

/** `network.search-debounce`: requests per character typed; about one means no debounce. */
export function analyzeSearchDebounce(capture: CaptureData): Analysis {
  const check = checks.debounce;
  const typing = judgeable(check, capture);
  if ('report' in typing) return typing;
  const characters = Math.max(typing.term.length, 1);
  const perCharacter = Math.round((typing.calls.length / characters) * 100) / 100;
  const pass = check.threshold?.pass ?? 0.5;
  const [first] = typing.calls;
  const problems: Problem[] =
    perCharacter > pass && first
      ? [
          {
            title: `The search asks the server on almost every keystroke: ${endpointOf(first)}`,
            description: `Typing "${typing.term}" made ${String(typing.calls.length)} request(s) for ${String(characters)} character(s). Without a pause in typing before asking, superseded requests load the server and can answer out of order, showing suggestions for an older term.`,
            recommendation:
              'Wait for a short pause in typing (debounce, around 200 to 300 ms) before asking, and cancel the request a newer one supersedes.',
            evidence: typing.calls.slice(0, 3).map((r) => request(r)),
          },
        ]
      : [];
  return conclude(check, capture, {
    value: perCharacter,
    problems,
    measurements: [
      { name: 'search requests', value: typing.calls.length, unit: 'count' },
      { name: 'characters typed', value: characters, unit: 'count' },
    ],
  });
}

/** `network.search-latency`: the search's slowest answer while typing. */
export function analyzeSearchLatency(capture: CaptureData): Analysis {
  const check = checks.searchLatency;
  const typing = judgeable(check, capture);
  if ('report' in typing) return typing;
  const timed = typing.calls.filter(
    (r): r is CapturedRequest & { durationMs: number } =>
      r.durationMs !== undefined && r.status !== undefined,
  );
  if (timed.length === 0) {
    return inconclusive(check, capture, 'the browser reported no timing for the search requests');
  }
  return conclude(check, capture, {
    value: Math.round(Math.max(...timed.map((r) => r.durationMs))),
    problems: slowEndpoints(timed, {
      title: 'Search suggestions are slow',
      what: 'request while typing',
      fix: 'Answer suggestions faster: cache frequent prefixes, or serve them from a search service built for it.',
    }),
  });
}

// ---------------------------------------------------------------- lazy requests

/** `network.lazy-requests`: requests made while the tool scrolled through the page that failed or got no answer. */
export function analyzeLazyRequests(capture: CaptureData): Analysis {
  const check = checks.lazy;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const window = scrollWindow(capture);
  if (!window) return inconclusive(check, capture, 'the capture did not scroll through the page');
  const scrolled = capture.requests.slice(window.from, window.to);
  const party = partyOf(capture);
  // What failed to arrive; a body the page cannot use is network.api-errors' finding.
  const failed = scrolled.flatMap((r) => {
    const how = deliveryFailure(r);
    return how ? [{ r, how }] : [];
  });
  const problems = distinct(failed, ({ r }) => requestLine(r)).map(({ r, how }): Problem => {
    const thirdParty = party(r.url) === 'third';
    return {
      title: `Request made while scrolling fails (${how}): ${requestLine(r)}`,
      description: `The page asked for this ${r.resourceType} only when the visitor scrolled toward it, and it did not arrive: content further down the page is missing.${thirdParty ? ' The host is a third party.' : ''}`,
      recommendation:
        r.status === undefined
          ? 'Make the host of this resource reachable, or remove the reference.'
          : statusMeaning(r.status).fix,
      evidence: [request(r)],
      ...(thirdParty ? { severity: 'minor' as const } : {}),
    };
  });
  return conclude(check, capture, {
    value: failed.length,
    problems,
    measurements: [{ name: 'requests while scrolling', value: scrolled.length, unit: 'count' }],
  });
}
