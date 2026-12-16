/**
 * The visual agent (agents/visual.md): runs the scenarios of its brief over
 * one capture per device and joins what each device shows, a defect on
 * several devices being one finding that names them all (across-devices.ts).
 * A live session confirms each device's defects on a fresh load, reading
 * what the page shows as its capture did.
 *
 * Stage 6b runs the passive scenarios: `visual.core`, `visual.lazy-media`
 * after the readiness scroll, and `visual.price-rendering`. The interactive
 * ones, such as carousels, tabs and dialogs, come in stage 6c.
 */
import { analyzeLazyMedia, analyzePriceFormat, analyzePrices, coreAnalyzers } from '../analyzers/visual.ts';
import { DEVICE_IDS } from '../browser/devices.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, PageType } from '../schemas/contract.ts';
import { sweepDevices, type DeviceCheck, type Outcome } from './across-devices.ts';

/** The checks of each scenario, on every device: what a page shows can differ at any width. */
function plansFor(pageType: PageType): Record<string, readonly DeviceCheck[]> {
  const core = Object.entries(coreAnalyzers(pageType)).map(([checkId, analyze]): DeviceCheck => ({
    checkId,
    devices: DEVICE_IDS,
    analyze,
  }));
  return {
    'visual.core': core,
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
    const { findings, outcomes, captures, coverage } = await sweepDevices(ctx, {
      plans: plansFor(ctx.brief.profile.pageType),
      remeasure: async (view, capture) => ({
        ...capture,
        layout: await view.layout(),
        visual: await view.visual(),
      }),
    });
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: metricsOf(captures, outcomes),
      coverage,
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
