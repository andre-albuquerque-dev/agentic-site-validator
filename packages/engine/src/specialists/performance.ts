/**
 * The performance agent (agents/performance.md): it runs alone, after the
 * others (ADR-0015), so no other work distorts its numbers. Stage 8a runs
 * performance.core: Lighthouse on the mobile preset, then the desktop one,
 * each judged on its own by the median of its runs (ADR-0025). A preset gets
 * one run when every metric is clearly good, and up to three when one is not.
 */
import { analyzeLab, labMetrics, needsAnother } from '../analyzers/performance.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { LAB_PRESETS, type LabPreset, type LabRun } from '../schemas/lab.ts';

const LATER: Readonly<Record<string, string>> = {
  'performance.interaction': 'stage 8b',
  'performance.media-weight': 'stage 8b',
  'performance.infinite-scroll': 'stage 8b',
  'performance.load-test': 'stage 8c',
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

/** The checks of performance.core on one preset, reported as they conclude. */
function report(ctx: AgentContext, preset: LabPreset, measured: PresetRuns): Finding[] {
  if (measured.unavailable !== undefined) {
    for (const analysis of analyzeLab([], preset)) {
      ctx.check({ ...analysis.report, reason: measured.unavailable });
    }
    return [];
  }
  const findings: Finding[] = [];
  for (const analysis of analyzeLab(measured.runs, preset)) {
    ctx.check(analysis.report);
    findings.push(...analysis.findings);
  }
  return findings;
}

/** The machine's calibration and the Lighthouse version, which every lab result states. */
function environment(all: readonly LabRun[]): Record<string, number> {
  const ok = all.filter((r) => r.error === undefined);
  if (ok.length === 0) return {};
  const indexes = ok.map((r) => r.benchmarkIndex).sort((a, b) => a - b);
  return { 'performance.benchmark-index': indexes[Math.floor(indexes.length / 2)] ?? 0 };
}

export const performanceAgent: SpecialistAgent = {
  id: 'performance',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    let metrics: Record<string, number> = {};
    const all: LabRun[] = [];
    for (const { id } of ctx.brief.scenarios) {
      if (id !== 'performance.core') {
        const later = LATER[id];
        scenariosSkipped.push({
          id,
          reason: later
            ? `this version of the performance agent does not run it yet (${later})`
            : 'not a performance scenario',
        });
        continue;
      }
      for (const preset of LAB_PRESETS) {
        const measured = await measure(ctx, preset);
        findings.push(...report(ctx, preset, measured));
        metrics = { ...metrics, ...labMetrics(measured.runs, preset) };
        all.push(...measured.runs);
      }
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
