/**
 * The network agent (agents/network.md): runs the scenarios of its brief, in
 * the brief's order of risk, over the run's captures (ADR-0018). It reads the
 * page load (capture A) and the typing in search (capture I), and never sends
 * a request itself: a failed request is re-observed on another load, never
 * replayed. Each check that finds defects is confirmed on that load before
 * its findings are called confirmed (ADR-0022): capture B for the page load,
 * capture R for the interactions.
 *
 * A defect is reported once, by the most specific check the brief runs: an
 * API call's error status by `network.api-errors`, and what failed to arrive
 * while the tool scrolled by `network.lazy-requests`.
 */
import { analyzeApiErrors, analyzeApiLatency, apiFailure } from '../analyzers/network-api.ts';
import {
  analyzeHttps,
  analyzeRedirects,
  analyzeSecurityHeaders,
  analyzeVersionDisclosure,
} from '../analyzers/network-document.ts';
import {
  analyzeLazyRequests,
  analyzeSearchDebounce,
  analyzeSearchLatency,
  analyzeSearchRequests,
} from '../analyzers/network-interaction.ts';
import {
  analyzeCachePolicy,
  analyzeCompression,
  analyzeFailedRequests,
  analyzeIncompleteRequests,
  analyzeMixedContent,
  analyzeTimeToFirstByte,
  excused,
  failureOf,
  isUnanswered,
  networkMetrics,
} from '../analyzers/network-load.ts';
import {
  analyzeRejectionHonored,
  analyzeRejectOption,
  analyzeTrackingBeforeConsent,
} from '../analyzers/network-privacy.ts';
import { isApiCall, KEEP_ALL, scrollWindow, type Leave } from '../analyzers/network-shared.ts';
import { analyzeThirdPartyMainThread } from '../analyzers/network-third-party.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { ON_INTERACTIONS, ON_LOAD, runChecks, type CheckRun, type Loads } from './checks-on-captures.ts';

interface Plan {
  loads: Loads;
  checks: readonly CheckRun[];
}

/** What failed to arrive while the tool scrolled: `network.lazy-requests`' own. */
function leftToScroll(capture: CaptureData): Leave {
  const window = scrollWindow(capture);
  if (!window) return KEEP_ALL;
  return (r, i) =>
    i >= window.from &&
    i < window.to &&
    (isUnanswered(failureOf(r)) || (r.status !== undefined && r.status >= 400 && !excused(r)));
}

/** What a check leaves to a more specific check the brief also runs. */
function owners(
  planned: ReadonlySet<string>,
): Record<'toScroll' | 'toApis', (capture: CaptureData) => Leave> {
  const scrolling = planned.has('network.lazy-requests');
  const apis = planned.has('network.api-health');
  const toScroll = (capture: CaptureData): Leave => (scrolling ? leftToScroll(capture) : KEEP_ALL);
  const toApis = (capture: CaptureData): Leave => {
    const scroll = toScroll(capture);
    return (r, i) => (apis && isApiCall(r)) || scroll(r, i);
  };
  return { toScroll, toApis };
}

/** The scenarios' checks. */
function plans(planned: ReadonlySet<string>): Readonly<Record<string, Plan>> {
  const { toScroll, toApis } = owners(planned);
  return {
    'network.core': {
      loads: ON_LOAD,
      checks: [
        { checkId: 'network.no-failed-requests', analyze: (c) => analyzeFailedRequests(c, toApis(c)) },
        { checkId: 'network.requests-complete', analyze: (c) => analyzeIncompleteRequests(c, toScroll(c)) },
        { checkId: 'network.no-mixed-content', analyze: analyzeMixedContent },
        { checkId: 'network.text-compression', analyze: analyzeCompression },
        { checkId: 'network.cache-policy', analyze: analyzeCachePolicy },
        { checkId: 'network.ttfb', analyze: analyzeTimeToFirstByte },
      ],
    },
    'network.security-headers': {
      loads: ON_LOAD,
      checks: [
        { checkId: 'network.https', analyze: analyzeHttps },
        { checkId: 'network.security-headers', analyze: analyzeSecurityHeaders },
        { checkId: 'network.no-version-disclosure', analyze: analyzeVersionDisclosure },
      ],
    },
    'network.redirects': {
      loads: ON_LOAD,
      checks: [{ checkId: 'network.redirect-chain', analyze: analyzeRedirects }],
    },
    'network.api-health': {
      loads: ON_LOAD,
      checks: [
        { checkId: 'network.api-errors', analyze: (c) => analyzeApiErrors(c, toScroll(c)) },
        { checkId: 'network.api-latency', analyze: analyzeApiLatency },
      ],
    },
    'network.privacy-signals': {
      loads: ON_LOAD,
      checks: [
        { checkId: 'network.consent-reject-option', analyze: analyzeRejectOption },
        { checkId: 'network.no-tracking-before-consent', analyze: analyzeTrackingBeforeConsent },
        { checkId: 'network.rejection-honored', analyze: analyzeRejectionHonored },
      ],
    },
    'network.search': {
      loads: ON_INTERACTIONS,
      checks: [
        { checkId: 'network.search-requests', analyze: analyzeSearchRequests },
        { checkId: 'network.search-debounce', analyze: analyzeSearchDebounce },
        { checkId: 'network.search-latency', analyze: analyzeSearchLatency },
      ],
    },
    'network.lazy-requests': {
      loads: ON_LOAD,
      checks: [{ checkId: 'network.lazy-requests', analyze: analyzeLazyRequests }],
    },
    'network.third-party-budget': {
      loads: ON_LOAD,
      checks: [{ checkId: 'network.third-party-main-thread', analyze: analyzeThirdPartyMainThread }],
    },
  };
}

export const networkAgent: SpecialistAgent = {
  id: 'network',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const byScenario = plans(new Set(ctx.brief.scenarios.map((s) => s.id)));
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of ctx.brief.scenarios) {
      const plan = byScenario[id];
      if (!plan) {
        scenariosSkipped.push({ id, reason: 'not a scenario of the network agent' });
        continue;
      }
      ctx.signal.throwIfAborted();
      findings.push(...(await runChecks(ctx, plan.loads, plan.checks)));
      scenariosRun.push(id);
    }
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: metricsOf(ctx.captures.a),
      coverage: { scenariosRun, scenariosSkipped, capsReached: ctx.captures.a?.capsReached ?? [] },
    };
  },
};

/** The page load's totals, for the judge and the report. */
function metricsOf(capture: CaptureData | undefined): Record<string, number> {
  if (!capture) return {};
  const calls = capture.requests.filter(isApiCall);
  return {
    ...networkMetrics(capture),
    'network.api-calls': calls.length,
    'network.failed-api-calls': calls.filter((r) => apiFailure(r) !== undefined).length,
    ...(capture.privacy ? { 'network.cookies-before-consent': capture.privacy.cookiesBefore.length } : {}),
    ...(capture.scripts
      ? { 'network.script-main-thread-ms': capture.scripts.reduce((sum, s) => sum + s.totalMs, 0) }
      : {}),
  };
}
