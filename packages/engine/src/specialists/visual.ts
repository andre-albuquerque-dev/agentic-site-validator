/**
 * The visual agent (agents/visual.md): runs the scenarios of its brief over
 * one capture per device and joins what each device shows, a defect on
 * several devices being one finding that names them all (across-devices.ts).
 * A live session confirms each device's defects on a fresh load, reading
 * what the page shows as its capture did.
 *
 * The passive scenarios read the captures: `visual.core`, `visual.design` on
 * the desktop and the phone whose first screens the report shows,
 * `visual.lazy-media` after the readiness scroll, and `visual.price-rendering`.
 * The interactive
 * ones, carousels, tabs and accordions, dialogs and search, run in live
 * sessions alongside (visual-interactive.ts), and confirm what they find once
 * the captures' re-checks are settled, so the follow-up budget is spent in a
 * fixed order.
 */
import { analyzeDesign } from '../analyzers/design.ts';
import { analyzeLazyMedia, analyzePriceFormat, analyzePrices, coreAnalyzers } from '../analyzers/visual.ts';
import { DEVICE_IDS, SHOWCASE } from '../browser/devices.ts';
import { DESIGN_CHECKS } from '../checks/design.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, PageType } from '../schemas/contract.ts';
import { sweepDevices, type DeviceCheck, type Outcome } from './across-devices.ts';
import { isInteractive, runInteractive, type InteractiveResult } from './visual-interactive.ts';

const NOTHING_INTERACTIVE: InteractiveResult = { findings: [], states: 0, capsReached: [] };

/**
 * The checks of each scenario, on every device: what a page shows can differ at
 * any width. Its design is judged on one computer and one phone.
 */
function plansFor(pageType: PageType): Record<string, readonly DeviceCheck[]> {
  const core = Object.entries(coreAnalyzers(pageType)).map(([checkId, analyze]): DeviceCheck => ({
    checkId,
    devices: DEVICE_IDS,
    analyze,
  }));
  return {
    'visual.core': core,
    'visual.design': DESIGN_CHECKS.map((check): DeviceCheck => ({
      checkId: check.id,
      devices: SHOWCASE,
      analyze: (capture) => analyzeDesign(check, capture),
    })),
    'visual.lazy-media': [
      { checkId: 'visual.lazy-media-loads', devices: DEVICE_IDS, analyze: analyzeLazyMedia },
    ],
    'visual.price-rendering': [
      { checkId: 'visual.prices-render', devices: DEVICE_IDS, analyze: analyzePrices },
      { checkId: 'visual.price-format', devices: DEVICE_IDS, analyze: analyzePriceFormat },
    ],
  };
}

export const visualAgent: SpecialistAgent = {
  id: 'visual',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const interactive = ctx.brief.scenarios.map((s) => s.id).filter(isInteractive);
    const [swept, confirmInteractive] = await Promise.all([
      sweepDevices(ctx, {
        plans: plansFor(ctx.brief.profile.pageType),
        own: interactive,
        remeasure: async (view, capture) => ({
          ...capture,
          layout: await view.layout(),
          visual: await view.visual(),
        }),
      }),
      interactive.length > 0 ? runInteractive(ctx, interactive) : undefined,
    ]);
    const opened = confirmInteractive ? await confirmInteractive() : NOTHING_INTERACTIVE;
    const findings = [...swept.findings, ...opened.findings];
    const { coverage } = swept;
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: { ...metricsOf(swept.captures, swept.outcomes), 'visual.states-checked': opened.states },
      coverage: { ...coverage, capsReached: [...new Set([...coverage.capsReached, ...opened.capsReached])] },
    };
  },
};

/** The largest value a measurement took on one device. */
function most(outcomes: readonly Outcome[], name: string): number {
  const values = outcomes.flatMap(
    (o) => o.analysis.report.measurements?.filter((m) => m.name === name).map((m) => m.value) ?? [],
  );
  return Math.max(0, ...values);
}

/** The run's totals across devices, for the judge and the report: each the most on one device. */
function metricsOf(captures: readonly CaptureData[], outcomes: readonly Outcome[]): Record<string, number> {
  return {
    'visual.devices-checked': captures.filter((c) => !c.blocked).length,
    'visual.broken-images': most(outcomes, 'broken images'),
    'visual.broken-icons': most(outcomes, 'broken icons'),
    'visual.rendering-bugs': most(outcomes, 'rendering bugs'),
    'visual.visible-error-texts': most(outcomes, 'visible error texts'),
    'visual.clipped-elements': most(outcomes, 'clipped elements'),
    'visual.covered-controls': most(outcomes, 'covered controls'),
    'visual.lazy-images-not-loaded': most(outcomes, 'lazy images not loaded'),
    'visual.broken-prices': most(outcomes, 'broken prices'),
  };
}
