/**
 * The validation report (docs/ARCHITECTURE.md#report). Versioned, so stored
 * reports stay readable when the schema evolves.
 */
import { z } from 'zod';
import { QUALITY_CHARACTERISTICS } from '../checks/catalog.ts';
import { FACETS } from '../checks/design.ts';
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
import { BusEvent, Language, RunPlan, RunStatus } from './messages.ts';

/** 2: a technical grade and a design one (ADR-0042, ADR-0043); report/stored.ts reads version 1. */
export const REPORT_SCHEMA_VERSION = 2;

const Facet = z.enum(FACETS);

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

/** One sentence of Claude's letter, with the incident, finding and design criterion IDs that support it. */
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

const Score = z.number().min(0).max(100);
export const Grade = z.enum(GRADES);
export type Grade = z.infer<typeof Grade>;

/** What one check that failed or went to review took from the technical score (ADR-0042). */
export const Loss = z.strictObject({
  checkId: z.string().min(1),
  /** Its worst defect's. */
  severity: Severity,
  confidence: Confidence,
  /** The check went to review: it took less than a failure would. */
  review: z.literal(true).optional(),
  /** Its part of what the score is missing: every loss adds up to 100 less the score. */
  points: z.number().nonnegative(),
  /** The score with this one fixed and everything else as it is. */
  scoreIfFixed: Score,
  incidentIds: z.array(z.string()).min(1),
  /** The findings behind it: how many places show the defect. */
  occurrences: Count,
});
export type Loss = z.infer<typeof Loss>;

/** What works: every failure, whatever its severity, takes a share of the score. */
export const TechnicalGrade = z.strictObject({
  /** Null when too little was checked to say. */
  score: Score.nullable(),
  grade: Grade.nullable(),
  /** The largest first. */
  losses: z.array(Loss),
  /** Check results that concluded over those that applied, per check and device; design criteria left out. */
  coverage: Ratio,
  /** The agents without a result: their area is not in the grade, whatever it is, and the reader must know. */
  missing: z.array(SpecialistId),
  /** What holds the grade back, or withholds it: results that did not conclude, or agents without a result. */
  held: z.enum(['coverage', 'agents']).optional(),
});
export type TechnicalGrade = z.infer<typeof TechnicalGrade>;

/** Points taken from a score: every part adds up to 100 less the score. */
const Points = z.number().nonnegative();

/** One facet of the design, and the criteria behind it. */
export const FacetScore = z.strictObject({
  facet: Facet,
  /** What its criteria took from the measured score. */
  points: Points,
  /** Claude's rating of the facet, when the user asked for the review. */
  reviewed: Score.optional(),
  /** Those the page let us measure, the costliest first. */
  criteria: z.array(
    z.strictObject({
      checkId: z.string().min(1),
      /** Its mean over the devices: 100 is the ideal. */
      score: Score,
      points: Points,
      devices: z.array(z.strictObject({ device: z.string(), score: Score })).min(1),
    }),
  ),
});
export type FacetScore = z.infer<typeof FacetScore>;

const Prose = (max: number) => z.string().trim().min(1).max(max);

/** Characters of each text of Claude's review, and how many of its lists are kept. */
export const DESIGN_REVIEW_LIMITS = {
  impression: 600,
  comment: 400,
  strengths: 4,
  strength: 220,
  problems: 6,
  title: 140,
  where: 200,
  why: 320,
  suggestion: 320,
} as const;
const LIMITS = DESIGN_REVIEW_LIMITS;

/** A designer's review of the page's images by Claude, only when the user asks for it (ADR-0043). */
export const DesignReview = z.strictObject({
  language: Language,
  /** What a visitor feels in the first seconds. */
  impression: Prose(LIMITS.impression),
  facets: z
    .array(z.strictObject({ facet: Facet, score: Score, comment: Prose(LIMITS.comment) }))
    .length(FACETS.length),
  strengths: z.array(Prose(LIMITS.strength)).max(LIMITS.strengths),
  problems: z
    .array(
      z.strictObject({
        title: Prose(LIMITS.title),
        /** Where on the page, in words a visitor would use. */
        where: Prose(LIMITS.where),
        why: Prose(LIMITS.why),
        suggestion: Prose(LIMITS.suggestion),
      }),
    )
    .max(LIMITS.problems),
  model: z.string().min(1),
});
export type DesignReview = z.infer<typeof DesignReview>;

/** How it looks (ADR-0043): what the page's design criteria measured, and Claude's review when there is one. */
export const DesignGrade = z.strictObject({
  /** The measured score, or its mean with Claude's rating; null when neither could say. */
  score: Score.nullable(),
  grade: Grade.nullable(),
  /** From the criteria alone; null when the page let too few of them be measured. */
  measured: Score.nullable(),
  /** The mean of Claude's ratings. */
  reviewed: Score.optional(),
  facets: z.array(FacetScore),
  review: DesignReview.optional(),
  /** Why the review the user asked for is missing. */
  reviewNote: z.string().optional(),
  llm: LlmUsage.optional(),
});
export type DesignGrade = z.infer<typeof DesignGrade>;

/** The judge's verdict (agents/judge.md): two grades by code, and Claude's letter when the user turns it on. */
export const JudgeVerdict = z.strictObject({
  technical: TechnicalGrade,
  design: DesignGrade,
  /** The verdict in Claude's words (ADR-0033); without it, the report says it from the numbers. */
  letter: z.strictObject({ language: Language, sentences: z.array(VerdictSentence).min(1) }).optional(),
  /** Why Claude's letter was not used, when Claude was on. */
  claudeNote: z.string().optional(),
  llm: LlmUsage.optional(),
  /** The grade an older version gave this report, which this one graded again from the same evidence. */
  regraded: z.strictObject({ score: Score.nullable(), grade: Grade.nullable() }).optional(),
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
