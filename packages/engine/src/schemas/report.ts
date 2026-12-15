/**
 * The validation report (docs/ARCHITECTURE.md#report). Versioned, so stored
 * reports stay readable when the schema evolves.
 */
import { z } from 'zod';
import { QUALITY_CHARACTERISTICS } from '../checks/catalog.ts';
import {
  AgentId,
  AgentResult,
  CheckStatus,
  Confidence,
  ResultStatus,
  Severity,
  SiteProfile,
} from './contract.ts';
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

const Count = z.int().nonnegative();

/** A measure in the ISO/IEC 25023 form X = A / B; `value` is null when B is 0. */
export const Ratio = z.strictObject({
  numerator: Count,
  denominator: Count,
  value: z.number().min(0).max(1).nullable(),
});
export type Ratio = z.infer<typeof Ratio>;

/** Checks per status, each check counted once over its devices. */
const StatusCounts = z.record(CheckStatus, Count);

/**
 * The quality measures (docs/QUALITY-MODEL.md, ADR-0023), computed from the
 * run's checks, findings, plan and incidents. Ratings and the release
 * recommendation are the tool's published criteria.
 */
export const Quality = z.strictObject({
  checks: StatusCounts,
  /** Passed over decided (passed + failed). Checks for review are counted apart. */
  passRate: Ratio,
  /** Concluded (passed, failed or review) over attempted (all but not applicable). */
  evaluationCoverage: Ratio,
  /** Planned scenarios that ran, over the applicable ones: planned or left out for budget. */
  scenarioCoverage: Ratio,
  /** Confirmed findings over all findings. */
  confirmationRate: Ratio,
  /** Findings per severity and confidence: ordinal labels are counted, never averaged. */
  findings: z.record(Severity, z.record(Confidence, Count)),
  incidents: z.strictObject({ count: Count, findingsPerIncident: z.number().nonnegative().nullable() }),
  /** Failed checks judged by a published standard, per standard and clause. */
  conformanceGaps: z.array(
    z.strictObject({
      source: z.string().min(1),
      clause: z.string().min(1).optional(),
      url: z.url(),
      checkIds: z.array(z.string().min(1)).min(1),
    }),
  ),
  /** One entry per ISO/IEC 25010:2023 characteristic, in the model's order. */
  characteristics: z.array(
    z.strictObject({
      characteristic: z.enum(QUALITY_CHARACTERISTICS),
      checks: StatusCounts,
      passRate: Ratio,
      rating: z.enum(['meets', 'partly-meets', 'does-not-meet', 'not-assessed']),
    }),
  ),
  release: z.strictObject({
    recommendation: z.enum(['ready', 'ready-with-risks', 'not-ready', 'not-assessed']),
    reasons: z.array(z.string().min(1)).min(1),
  }),
});
export type Quality = z.infer<typeof Quality>;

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
  quality: Quality,
  timeline: z.array(TimelineEntry),
  privacy: PrivacySummary,
  /** The judge's verdict arrives in stage 10. */
  verdict: z.null(),
  events: z.array(BusEvent),
  /** Steps and observations left out of `events` past their sender's limit; steps stay in each agent's result. */
  droppedEvents: z.int().nonnegative(),
});
export type Report = z.infer<typeof Report>;
