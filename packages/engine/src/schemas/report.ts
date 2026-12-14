/**
 * The validation report (docs/ARCHITECTURE.md#report). Versioned, so stored
 * reports stay readable when the schema evolves.
 */
import { z } from 'zod';
import { AgentId, AgentResult, ResultStatus, Severity, SiteProfile } from './contract.ts';
import { BusEvent, RunPlan } from './messages.ts';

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

export const Report = z.strictObject({
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  runId: z.string().min(1),
  url: z.string().min(1),
  status: z.enum(['completed', 'blocked', 'failed']),
  reason: z.string().optional(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  durationMs: z.int().nonnegative(),
  profile: SiteProfile.optional(),
  plan: RunPlan.optional(),
  agents: z.array(AgentResult),
  incidents: z.array(Incident),
  timeline: z.array(TimelineEntry),
  privacy: PrivacySummary,
  /** The judge's verdict arrives in stage 10. */
  verdict: z.null(),
  events: z.array(BusEvent),
});
export type Report = z.infer<typeof Report>;
