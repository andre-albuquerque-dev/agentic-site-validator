/**
 * The network agent (agents/network.md): runs the scenarios of its brief, in
 * the brief's order of risk, over the run's captures (ADR-0018). It reads the
 * requests of the page load and the main document's headers, and never sends
 * a request itself: a failed request is re-observed on capture B, the page
 * loaded again, never replayed. Each check that finds defects is confirmed on
 * that load before its findings are called confirmed (ADR-0022); confirming
 * several checks on it spends one follow-up.
 *
 * This part (ROADMAP, stage 5b) runs the page load's scenarios; the ones that
 * need API bodies, cookies or interactions come in 5c, and are listed as
 * skipped with the reason until then.
 */
import { confirmByReproduction, type Analysis } from '../analyzers/confirm.ts';
import {
  analyzeHttps,
  analyzeRedirects,
  analyzeSecurityHeaders,
  analyzeVersionDisclosure,
} from '../analyzers/network-document.ts';
import {
  analyzeCachePolicy,
  analyzeCompression,
  analyzeFailedRequests,
  analyzeIncompleteRequests,
  analyzeMixedContent,
  analyzeTimeToFirstByte,
  networkMetrics,
} from '../analyzers/network-load.ts';
import { CHECKS } from '../checks/catalog.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';

type Analyze = (capture: CaptureData) => Analysis;

/** The analyzers each scenario runs, one per check, on capture A. */
const SCENARIOS: Readonly<Record<string, readonly Analyze[]>> = {
  'network.core': [
    analyzeFailedRequests,
    analyzeIncompleteRequests,
    analyzeMixedContent,
    analyzeCompression,
    analyzeCachePolicy,
    analyzeTimeToFirstByte,
  ],
  'network.security-headers': [analyzeHttps, analyzeSecurityHeaders, analyzeVersionDisclosure],
  'network.redirects': [analyzeRedirects],
};

export const NOT_YET = 'runs with the API, privacy and interaction checks (ROADMAP, stage 5c)';

export const networkAgent: SpecialistAgent = {
  id: 'network',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of ctx.brief.scenarios) {
      const analyzers = SCENARIOS[id];
      if (!analyzers) {
        scenariosSkipped.push({ id, reason: NOT_YET });
        continue;
      }
      ctx.signal.throwIfAborted();
      findings.push(...(await runScenario(ctx, id, analyzers)));
      scenariosRun.push(id);
    }
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: networkMetrics(ctx.captures.a),
      coverage: { scenariosRun, scenariosSkipped, capsReached: ctx.captures.a?.capsReached ?? [] },
    };
  },
};

async function runScenario(ctx: AgentContext, id: string, analyzers: readonly Analyze[]): Promise<Finding[]> {
  const a = ctx.captures.a;
  if (!a) {
    for (const check of CHECKS.filter((c) => c.scenarioId === id)) {
      ctx.check({ checkId: check.id, status: 'inconclusive', reason: 'capture A was not recorded' });
    }
    return [];
  }
  const findings: Finding[] = [];
  for (const analyze of analyzers) {
    ctx.signal.throwIfAborted();
    const analysis = await confirmByReproduction(analyze(a), analyze, {
      reproduce: () => ctx.captures.reproduction(),
      // One follow-up for capture B, however many checks it confirms.
      followUp: (what) => ctx.followUp(what, 'B'),
    });
    ctx.check(analysis.report);
    findings.push(...analysis.findings);
  }
  return findings;
}
