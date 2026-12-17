/**
 * Builds the validation report (docs/ARCHITECTURE.md#report) from what a run
 * produced and from its event log. The report is redacted and validated against
 * its schema, so a broken report fails loudly instead of reaching the user.
 */
import { iso } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import type { EventBus } from '../messaging/event-bus.ts';
import type { AgentResult, SiteProfile } from '../schemas/contract.ts';
import type { RunOptions, RunPlan } from '../schemas/messages.ts';
import { Report, REPORT_SCHEMA_VERSION, type JudgeVerdict, type RunEnvironment } from '../schemas/report.ts';
import { judgeRun } from '../judge/verdict.ts';
import { consolidate } from './incidents.ts';
import { qualityMeasures } from './quality-measures.ts';
import { timelineFromLog } from './timeline.ts';

/** What a run knows when it ends. Later stages of a run fill more of it. */
export interface RunOutcome {
  status: Report['status'];
  reason?: string;
  profile?: SiteProfile;
  plan?: RunPlan;
  agents?: AgentResult[];
  /** The verdict Claude wrote, already checked; otherwise the judge's code writes it here. */
  verdict?: JudgeVerdict | null;
}

export interface ReportInput extends RunOutcome {
  bus: EventBus;
  environment: RunEnvironment;
  /** The URL as the user typed it; redacted here. */
  url: string;
  options: RunOptions;
  startedAt: number;
  finishedAt: number;
}

export function buildReport(input: ReportInput): Report {
  const { bus, options, agents = [] } = input;
  const { redactor } = bus;
  const incidents = consolidate(agents.flatMap((a) => a.findings));
  return Report.parse(
    compact({
      schemaVersion: REPORT_SCHEMA_VERSION,
      runId: bus.runId,
      url: redactor.url(input.url),
      status: input.status,
      reason: input.reason === undefined ? undefined : redactor.text(input.reason),
      startedAt: iso(input.startedAt),
      finishedAt: iso(input.finishedAt),
      durationMs: input.finishedAt - input.startedAt,
      environment: input.environment,
      profile: input.profile,
      plan: input.plan,
      agents,
      incidents,
      quality: qualityMeasures({ status: input.status, agents, plan: input.plan, incidents }),
      timeline: timelineFromLog(bus.log),
      privacy: { redactions: redactor.summary(), claudeUsed: options.claude },
      verdict: input.verdict === undefined ? judgeRun(agents, incidents) : input.verdict,
      events: bus.log,
      droppedEvents: bus.dropped,
    }),
  );
}
