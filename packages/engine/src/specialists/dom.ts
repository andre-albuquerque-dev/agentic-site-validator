/**
 * The dom agent (agents/dom.md): reads the desktop page load it shares with
 * console and network (capture A), and runs its scenarios in the brief's
 * order of risk. Each check that finds a defect is confirmed on capture B,
 * the reload, before its findings are called confirmed (ADR-0022): a
 * locator kept on both loads survives a reload.
 *
 * Forms are read on the same load, by their markup. Dynamic content and
 * search read capture I, where the safe interactions of console's smoke test
 * already ran, and confirm on capture R: the agent opens no session and types
 * no term of its own.
 */
import {
  analyzeAccessibleNames,
  analyzeFragments,
  analyzeLocators,
  analyzeRepeatedItems,
  analyzeUniqueIds,
} from '../analyzers/dom.ts';
import { analyzeAxe } from '../analyzers/dom-a11y.ts';
import {
  analyzeInputPurpose,
  analyzeRequiredFields,
  analyzeVisibleLabels,
  unlabeled,
} from '../analyzers/dom-forms.ts';
import { analyzeDynamicLocators, analyzeSearchSuggestions, appeared } from '../analyzers/dom-opened.ts';
import {
  analyzeHeadingOutline,
  analyzePageLanguage,
  analyzePageTitle,
  analyzeSearchMetadata,
  analyzeServerRendered,
  analyzeSharePreview,
  analyzeStructuredData,
} from '../analyzers/dom-seo.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { ON_INTERACTIONS, ON_LOAD, runChecks, type CheckRun, type Loads } from './checks-on-captures.ts';

/** The scenarios that read what the safe interactions opened: capture I, confirmed on R. */
const ON_I = new Set(['dom.dynamic-content', 'dom.search']);

/** The checks of each scenario. */
function plans(planned: ReadonlySet<string>): Readonly<Record<string, readonly CheckRun[]>> {
  const itemsChecked = planned.has('dom.repeated-items');
  return {
    'dom.core': [
      { checkId: 'dom.accessible-names', analyze: analyzeAccessibleNames },
      { checkId: 'dom.unique-ids', analyze: analyzeUniqueIds },
      { checkId: 'dom.testable-locators', analyze: (capture) => analyzeLocators(capture, { itemsChecked }) },
      { checkId: 'dom.automated-accessibility', analyze: analyzeAxe },
    ],
    'dom.repeated-items': [{ checkId: 'dom.repeated-items', analyze: analyzeRepeatedItems }],
    'dom.in-page-links': [{ checkId: 'dom.fragment-targets', analyze: analyzeFragments }],
    'dom.seo': [
      { checkId: 'dom.page-language', analyze: analyzePageLanguage },
      { checkId: 'dom.page-title', analyze: analyzePageTitle },
      { checkId: 'dom.heading-outline', analyze: analyzeHeadingOutline },
      { checkId: 'dom.structured-data', analyze: analyzeStructuredData },
      { checkId: 'dom.search-metadata', analyze: analyzeSearchMetadata },
      { checkId: 'dom.share-preview', analyze: analyzeSharePreview },
      { checkId: 'dom.server-rendered', analyze: analyzeServerRendered },
    ],
    'dom.forms': [
      { checkId: 'dom.visible-labels', analyze: analyzeVisibleLabels },
      { checkId: 'dom.required-fields', analyze: analyzeRequiredFields },
      { checkId: 'dom.input-purpose', analyze: analyzeInputPurpose },
    ],
    'dom.dynamic-content': [{ checkId: 'dom.dynamic-locators', analyze: analyzeDynamicLocators }],
    'dom.search': [{ checkId: 'dom.search-suggestions', analyze: analyzeSearchSuggestions }],
  };
}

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
        scenariosSkipped.push({ id, reason: 'not a dom scenario' });
        continue;
      }
      ctx.signal.throwIfAborted();
      const loads: Loads = ON_I.has(id) ? ON_INTERACTIONS : ON_LOAD;
      findings.push(...(await runChecks(ctx, loads, checks)));
      scenariosRun.push(id);
    }
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: {
        ...testabilityMetrics(ctx.captures.a),
        ...axeMetrics(ctx.captures.a),
        ...(scenariosRun.includes('dom.forms') ? formMetrics(ctx.captures.a) : {}),
        ...(scenariosRun.includes('dom.dynamic-content') ? await dynamicMetrics(ctx) : {}),
      },
      coverage: { scenariosRun, scenariosSkipped, capsReached: ctx.captures.a?.capsReached ?? [] },
    };
  },
};

/** Fields labeled only by a placeholder or a title. */
function formMetrics(capture: CaptureData | undefined): Record<string, number> {
  return capture?.forms ? { 'dom.unlabeled-fields': unlabeled(capture.forms).length } : {};
}

/** Controls that showed only after an interaction; capture I is taken already when the scenario ran. */
async function dynamicMetrics(ctx: AgentContext): Promise<Record<string, number>> {
  const outcome = await ctx.captures.interaction();
  const opened = 'capture' in outcome ? outcome.capture.opened : undefined;
  return opened ? { 'dom.dynamic-elements': appeared(opened).length } : {};
}

/** axe-core's counts: rules failed, and rules it could not decide, for manual review. */
function axeMetrics(capture: CaptureData | undefined): Record<string, number> {
  const axe = capture?.axe;
  if (!axe) return {};
  return { 'dom.axe-violations': axe.violations.length, 'dom.axe-manual-review': axe.incomplete };
}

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
