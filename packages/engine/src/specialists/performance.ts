/**
 * The performance agent (agents/performance.md): it runs alone, after the
 * others (ADR-0015), so no other work distorts its numbers. Stage 8a runs
 * performance.core: Lighthouse on the mobile preset, then the desktop one,
 * each judged on its own by the median of its runs (ADR-0025). A preset gets
 * one run when every metric is clearly good, and up to three when one is not.
 * Stage 8b adds media weight, interactions and infinite scroll, measured with
 * what the browser reports (performance-live.ts, ADR-0026).
 */
import { analyzeLab, labMetrics, needsAnother } from '../analyzers/performance.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { LAB_PRESETS, type LabPreset, type LabRun } from '../schemas/lab.ts';
import type { Analysis } from '../analyzers/confirm.ts';
import { FindingJoiner } from './joined-findings.ts';
import { infiniteScroll, interaction, mediaWeight, type ScenarioResult } from './performance-live.ts';

const LATER: Readonly<Record<string, string>> = {
  'performance.load-test': 'stage 8c',
};

/** The stage 8b scenarios, each its own way of measuring (performance-live.ts). */
const LIVE: Readonly<Record<string, (ctx: AgentContext) => Promise<ScenarioResult>>> = {
  'performance.media-weight': mediaWeight,
  'performance.interaction': interaction,
  'performance.infinite-scroll': infiniteScroll,
};

interface PresetRuns {
  runs: LabRun[];
  /** Why the preset could not be measured at all. */
  unavailable?: string;
}

/** Runs Lighthouse on a preset until its results can be judged, or a run cannot be had. */
async function measure(ctx: AgentContext, preset: LabPreset): Promise<PresetRuns> {
  const runs: LabRun[] = [];
  do {
    ctx.signal.throwIfAborted();
    const outcome = await ctx.captures.lab(preset, { signal: ctx.signal });
    if ('unavailable' in outcome)
      return runs.length > 0 ? { runs } : { runs, unavailable: outcome.unavailable };
    runs.push(outcome.run);
  } while (needsAnother(runs));
  return { runs };
}

/** The analyses of performance.core on one preset; inconclusive, with the reason, when it could not be measured. */
function analysesOf(preset: LabPreset, measured: PresetRuns): Analysis[] {
  const { unavailable } = measured;
  if (unavailable === undefined) return analyzeLab(measured.runs, preset);
  return analyzeLab([], preset).map((a) => ({ ...a, report: { ...a.report, reason: unavailable } }));
}

/** The machine's calibration and the Lighthouse version, which every lab result states. */
function environment(all: readonly LabRun[]): Record<string, number> {
  const ok = all.filter((r) => r.error === undefined);
  if (ok.length === 0) return {};
  const indexes = ok.map((r) => r.benchmarkIndex).sort((a, b) => a - b);
  return { 'performance.benchmark-index': indexes[Math.floor(indexes.length / 2)] ?? 0 };
}

/** performance.core: Lighthouse on each preset, judged on its own. */
async function core(ctx: AgentContext): Promise<ScenarioResult & { runs: LabRun[] }> {
  const findings: Finding[] = [];
  let metrics: Record<string, number> = {};
  const runs: LabRun[] = [];
  // Each preset reports as soon as it is measured; finding IDs stay unique across both.
  const joiner = new FindingJoiner();
  for (const preset of LAB_PRESETS) {
    const measured = await measure(ctx, preset);
    findings.push(...joiner.report(ctx, analysesOf(preset, measured)));
    metrics = { ...metrics, ...labMetrics(measured.runs, preset) };
    runs.push(...measured.runs);
  }
  return { findings, metrics, runs };
}

/** Why a scenario is not run, when this agent has no way to run it yet. */
const skipReason = (id: string) => {
  const later = LATER[id];
  return later
    ? `this version of the performance agent does not run it yet (${later})`
    : 'not a performance scenario';
};

export const performanceAgent: SpecialistAgent = {
  id: 'performance',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    let metrics: Record<string, number> = {};
    const all: LabRun[] = [];
    for (const { id } of ctx.brief.scenarios) {
      const live = LIVE[id];
      if (id !== 'performance.core' && !live) {
        scenariosSkipped.push({ id, reason: skipReason(id) });
        continue;
      }
      ctx.signal.throwIfAborted();
      const result: ScenarioResult & { runs?: LabRun[] } = live ? await live(ctx) : await core(ctx);
      findings.push(...result.findings);
      metrics = { ...metrics, ...result.metrics };
      all.push(...(result.runs ?? []));
      scenariosRun.push(id);
    }
    const warnings = [...new Set(all.flatMap((r) => r.warnings))];
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: { ...metrics, ...environment(all) },
      coverage: {
        scenariosRun,
        scenariosSkipped,
        capsReached: warnings.map((w) => `lighthouse: ${w}`.slice(0, 200)),
      },
    };
  },
};
