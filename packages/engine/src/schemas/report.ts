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
  LlmUsage,
  ResultStatus,
  Severity,
  SiteProfile,
  SpecialistId,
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

export const GRADES = ['A', 'B', 'C', 'D', 'F'] as const;

/** One sentence of the verdict, with the incident and finding IDs that support it. */
export const VerdictSentence = z.strictObject({
  text: z.string().min(1).max(400),
  cites: z.array(z.string().min(1)),
});
export type VerdictSentence = z.infer<typeof VerdictSentence>;

/** A measure in the ISO/IEC 25023 form X = A / B; `value` is null when B is 0. */
export const Ratio = z.strictObject({
  numerator: Count,
  denominator: Count,
  value: z.number().min(0).max(1).nullable(),
});
export type Ratio = z.infer<typeof Ratio>;

/** The judge's verdict (agents/judge.md, ADR-0033): scores and grade by code, the text by code or Claude. */
export const JudgeVerdict = z.strictObject({
  areas: z.array(
    z.strictObject({
      area: SpecialistId,
      weight: Count,
      /** 0 to 100, or null when the area has no coverage. */
      score: z.number().min(0).max(100).nullable(),
      /** Why the area has no score, or how it was scored. */
      reason: z.string().min(1),
      incidentIds: z.array(z.string()),
      /**
       * What the score lost, one entry per failed check: its worst incident's
       * severity weight times its confidence multiplier (site-rating-rubric).
       * Empty for performance, which Lighthouse scores, and before ADR-0037.
       */
      deductions: z
        .array(
          z.strictObject({
            checkId: z.string().min(1),
            severity: Severity,
            confidence: Confidence,
            points: z.number().positive(),
            incidentIds: z.array(z.string()).min(1),
            /** The findings behind it: how many places show the defect. */
            occurrences: Count,
          }),
        )
        .default([]),
      /** Incidents of checks that went to review: listed, never subtracted. */
      reviewIds: z.array(z.string()).default([]),
    }),
  ),
  /** The weighted mean of the scored areas, or null without a grade. */
  score: z.number().min(0).max(100).nullable(),
  grade: z.enum(GRADES).nullable(),
  /** Why there is no grade, or what capped it; empty when neither applies. */
  gradeNote: z.string(),
  /** Check results that concluded over those that applied, per check and device; absent before ADR-0040. */
  coverage: Ratio.optional(),
  topFixes: z
    .array(
      z.strictObject({
        incidentId: z.string().min(1),
        severity: Severity,
        confidence: Confidence,
        title: z.string().min(1),
        findingIds: z.array(z.string()).min(1),
        /** Its check went to review: worth a look, but it took no points. */
        review: z.literal(true).optional(),
      }),
    )
    .max(5),
  limits: z.array(z.string().min(1)),
  sentences: z.array(VerdictSentence).min(1),
  writtenBy: z.enum(['code', 'claude']),
  /** Why Claude's text was not used, when Claude was on. */
  claudeNote: z.string().optional(),
  llm: LlmUsage.optional(),
});
export type JudgeVerdict = z.infer<typeof JudgeVerdict>;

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
  /** The judge's verdict; null when no agent ran, as on a blocked page. */
  verdict: JudgeVerdict.nullable(),
  events: z.array(BusEvent),
  /** Steps and observations left out of `events` past their sender's limit; steps stay in each agent's result. */
  droppedEvents: z.int().nonnegative(),
});
export type Report = z.infer<typeof Report>;
