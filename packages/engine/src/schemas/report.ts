/**
 * The validation report (docs/ARCHITECTURE.md#report). Versioned, so stored
 * reports stay readable when the schema evolves.
 */
import { z } from 'zod';
import { AgentId, AgentResult, ResultStatus, Severity, SiteProfile } from './contract.ts';
import { BusEvent, RunPlan, RunStatus } from './messages.ts';

export const REPORT_SCHEMA_VERSION = 1;

/** Findings from one or more agents that share evidence, so one root cause counts once. */
export const Incident = z.strictObject({
  id: z.string().min(1),
  severity: Severity,
  findingIds: z.array(z.string()).min(1),
  agents: z.array(AgentId).min(1),
  /** The shared evidence keys, such as `request:GET https://…` or `selector:img.hero`. */
  sharedEvidence: z.array(z.string()),
});
export type Incident = z.infer<typeof Incident>;

export const TimelineEntry = z.strictObject({
  agentId: AgentId,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  durationMs: z.int().nonnegative(),
  attempts: z.int().positive(),
  status: ResultStatus,
});
export type TimelineEntry = z.infer<typeof TimelineEntry>;

export const PrivacySummary = z.strictObject({
  /** Redactions by type, as counts only. */
  redactions: z.record(z.string(), z.int().nonnegative()),
  claudeUsed: z.boolean(),
});

/** Where the run happened, so its results can be reproduced and compared (report/environment.ts). */
export const RunEnvironment = z.strictObject({
  /** This engine's version. */
  engine: z.string().min(1),
  node: z.string().min(1),
  /** Operating system, release and CPU architecture, as Node reports them: `win32 10.0.26300 x64`. */
  os: z.string().min(1),
  playwright: z.string().min(1),
  /** The version of each browser engine the run opened, such as `chromium`. */
  browsers: z.record(z.string(), z.string().min(1)),
});
export type RunEnvironment = z.infer<typeof RunEnvironment>;

export const Report = z.strictObject({
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  runId: z.string().min(1),
  url: z.string().min(1),
  status: RunStatus,
  reason: z.string().optional(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  durationMs: z.int().nonnegative(),
  environment: RunEnvironment,
  profile: SiteProfile.optional(),
  plan: RunPlan.optional(),
  agents: z.array(AgentResult),
  incidents: z.array(Incident),
  timeline: z.array(TimelineEntry),
  privacy: PrivacySummary,
  /** The judge's verdict arrives in stage 10. */
  verdict: z.null(),
  events: z.array(BusEvent),
  /** Steps and observations left out of `events` past their sender's limit; steps stay in each agent's result. */
  droppedEvents: z.int().nonnegative(),
});
export type Report = z.infer<typeof Report>;
