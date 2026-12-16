/**
 * The dom agent (agents/dom.md): reads the desktop page load it shares with
 * console and network (capture A), and runs its scenarios in the brief's
 * order of risk. Each check that finds a defect is confirmed on capture B,
 * the reload, before its findings are called confirmed (ADR-0022): a
 * locator kept on both loads survives a reload.
 *
 * Stage 7a runs the scenarios that read the page as it loads; forms, dynamic
 * content and search come with stage 7c.
 */
import {
  analyzeAccessibleNames,
  analyzeFragments,
  analyzeLocators,
  analyzeRepeatedItems,
  analyzeUniqueIds,
} from '../analyzers/dom.ts';
import {
  analyzeHeadingOutline,
  analyzePageLanguage,
  analyzePageTitle,
  analyzeSearchMetadata,
  analyzeStructuredData,
} from '../analyzers/dom-seo.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { ON_LOAD, runChecks, type CheckRun } from './checks-on-captures.ts';

/** The checks of each scenario this version runs. */
function plans(planned: ReadonlySet<string>): Readonly<Record<string, readonly CheckRun[]>> {
  const itemsChecked = planned.has('dom.repeated-items');
  return {
    'dom.core': [
      { checkId: 'dom.accessible-names', analyze: analyzeAccessibleNames },
      { checkId: 'dom.unique-ids', analyze: analyzeUniqueIds },
      { checkId: 'dom.testable-locators', analyze: (capture) => analyzeLocators(capture, { itemsChecked }) },
    ],
    'dom.repeated-items': [{ checkId: 'dom.repeated-items', analyze: analyzeRepeatedItems }],
    'dom.in-page-links': [{ checkId: 'dom.fragment-targets', analyze: analyzeFragments }],
    'dom.seo': [
      { checkId: 'dom.page-language', analyze: analyzePageLanguage },
      { checkId: 'dom.page-title', analyze: analyzePageTitle },
      { checkId: 'dom.heading-outline', analyze: analyzeHeadingOutline },
      { checkId: 'dom.structured-data', analyze: analyzeStructuredData },
      { checkId: 'dom.search-metadata', analyze: analyzeSearchMetadata },
    ],
  };
}

const LATER = 'this version of the dom agent does not run it yet (stage 7c)';

export const domAgent: SpecialistAgent = {
  id: 'dom',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const scenarios = ctx.brief.scenarios;
    const byScenario = plans(new Set(scenarios.map((s) => s.id)));
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of scenarios) {
      const checks = byScenario[id];
      if (!checks) {
        scenariosSkipped.push({ id, reason: id.startsWith('dom.') ? LATER : 'not a dom scenario' });
        continue;
      }
      ctx.signal.throwIfAborted();
      findings.push(...(await runChecks(ctx, ON_LOAD, checks)));
      scenariosRun.push(id);
    }
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: testabilityMetrics(ctx.captures.a),
      coverage: { scenariosRun, scenariosSkipped, capsReached: ctx.captures.a?.capsReached ?? [] },
    };
  },
};

/** What agents/dom.md returns: the inventory's counts and the testability score. */
function testabilityMetrics(capture: CaptureData | undefined): Record<string, number> {
  const facts = capture?.testability;
  if (!facts) return {};
  const checked = facts.elements.slice(0, facts.checked);
  const resilient = checked.filter((el) => el.locator && !el.weakness).length;
  return {
    'dom.interactive-elements': facts.total,
    'dom.resilient-locators': resilient,
    ...(facts.checked > 0 ? { 'dom.testability-score': Math.round((resilient / facts.checked) * 100) } : {}),
    'dom.duplicate-ids': facts.duplicateIdsTotal,
  };
}
