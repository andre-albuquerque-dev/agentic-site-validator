/**
 * The agent contract (docs/ARCHITECTURE.md#agent-contract): what every agent
 * receives and returns. Every value crossing an agent boundary is parsed with
 * these schemas, so a broken contract fails loudly instead of corrupting a report.
 */
import { z } from 'zod';

export const SPECIALIST_IDS = ['visual', 'responsive', 'dom', 'console', 'network', 'performance'] as const;
export const AGENT_IDS = ['lead', ...SPECIALIST_IDS, 'judge'] as const;

export const AgentId = z.enum(AGENT_IDS);
export type AgentId = z.infer<typeof AgentId>;
export const SpecialistId = z.enum(SPECIALIST_IDS);
export type SpecialistId = z.infer<typeof SpecialistId>;

const Timestamp = z.iso.datetime();
const NonEmpty = z.string().min(1);
const Count = z.int().nonnegative();

export const Severity = z.enum(['critical', 'major', 'minor', 'info']);
export type Severity = z.infer<typeof Severity>;
export const Confidence = z.enum(['confirmed', 'likely', 'possible']);
export type Confidence = z.infer<typeof Confidence>;

/** Evidence that supports a finding. Every kind is redacted before it is stored. */
export const Evidence = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('selector'), selector: NonEmpty, snippet: z.string().optional() }),
  z.strictObject({
    kind: z.literal('request'),
    method: NonEmpty,
    url: NonEmpty,
    status: z.int().optional(),
    resourceType: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal('console'),
    level: z.enum(['error', 'warning', 'info']),
    text: NonEmpty,
    source: z.string().optional(),
  }),
  z.strictObject({ kind: z.literal('note'), text: NonEmpty }),
]);
export type Evidence = z.infer<typeof Evidence>;

/**
 * Upper bounds that keep findings short and direct (agents/shared.md, "How to
 * answer"): a title names the problem and where it is, the description fits in
 * three short sentences, the recommendation is one action.
 */
export const TEXT_LIMITS = { title: 120, description: 600, recommendation: 400 } as const;

/** A finding cites the rules it breaks, not a reading list. */
export const MAX_REFERENCES = 5;

/**
 * The rule behind a finding, so the user can check it at the source:
 * `{ source: 'WCAG 2.2', clause: '1.4.10', url: 'https://www.w3.org/TR/WCAG22/#reflow' }`.
 */
export const Reference = z.strictObject({
  /** The standard, specification or guide, with its version: `WCAG 2.2`, `RFC 9110`, `OWASP ASVS 5.0`. */
  source: NonEmpty.max(80),
  /** The success criterion, section or rule within the source: `1.4.10`, `15.5.4`. */
  clause: NonEmpty.max(40).optional(),
  /** A public HTTPS page of the source, ideally the clause itself. */
  url: z
    .url({ protocol: /^https$/ })
    .max(300)
    .optional(),
});
export type Reference = z.infer<typeof Reference>;

export const Finding = z.strictObject({
  id: NonEmpty,
  agentId: AgentId,
  severity: Severity,
  confidence: Confidence,
  title: NonEmpty.max(TEXT_LIMITS.title),
  description: NonEmpty.max(TEXT_LIMITS.description),
  evidence: z.array(Evidence).min(1),
  recommendation: NonEmpty.max(TEXT_LIMITS.recommendation),
  references: z.array(Reference).max(MAX_REFERENCES),
  scenarioId: z.string().optional(),
  /** The check this finding explains (ADR-0019); absent for exploration, follow-ups and Claude. */
  checkId: z.string().optional(),
  devices: z.array(z.string()).optional(),
  /**
   * With Claude on (ADR-0029): `claude` when Claude rewrote the description and
   * recommendation; otherwise why the text stayed as code wrote it.
   */
  explanation: z.enum(['claude', 'budget', 'refused', 'failed']).optional(),
});
export type Finding = z.infer<typeof Finding>;

/** The five statuses of a check (ADR-0019). `inconclusive` is never a failure and never a pass. */
export const CheckStatus = z.enum(['passed', 'failed', 'review', 'inconclusive', 'not-applicable']);
export type CheckStatus = z.infer<typeof CheckStatus>;

/** A value a check measured, with its unit and where it came from. */
export const Measurement = z.strictObject({
  name: NonEmpty.max(60),
  value: z.number(),
  unit: NonEmpty.max(16),
  device: z.string().optional(),
  /** The capture it was read from (ADR-0018), such as `A` or `device:iphone-15`. */
  capture: z.string().optional(),
});
export type Measurement = z.infer<typeof Measurement>;

/** Results a check can have for one device: enough for any measurement it needs. */
export const MAX_MEASUREMENTS = 20;

/**
 * One check's result on one device (ADR-0019). `failed` cites the findings
 * that explain it; `review` cites findings or says what to look at;
 * `inconclusive` and `not-applicable` say why.
 */
export const CheckResult = z
  .strictObject({
    checkId: z.string().regex(/^[a-z]+\.[a-z0-9-]+$/),
    agentId: SpecialistId,
    status: CheckStatus,
    reason: z.string().optional(),
    device: z.string().optional(),
    measurements: z.array(Measurement).max(MAX_MEASUREMENTS),
    /** What on the page shows it, by what it says there, for a criterion that reports no finding (ADR-0043). */
    examples: z.array(NonEmpty).max(2).optional(),
    findingIds: z.array(NonEmpty),
    confidence: Confidence.optional(),
    /** A stable hash of the check, the device and the normalized evidence, to compare runs. */
    fingerprint: z.string().regex(/^[0-9a-f]{16}$/),
  })
  .refine(
    (r) => (r.status !== 'inconclusive' && r.status !== 'not-applicable') || Boolean(r.reason?.trim()),
    { error: 'an inconclusive or not-applicable check needs a reason', path: ['reason'] },
  )
  .refine((r) => r.status !== 'failed' || r.findingIds.length > 0, {
    error: 'a failed check cites the findings that explain it',
    path: ['findingIds'],
  })
  .refine((r) => r.status !== 'review' || r.findingIds.length > 0 || Boolean(r.reason?.trim()), {
    error: 'a check for review cites findings or says what to look at',
    path: ['reason'],
  });
export type CheckResult = z.infer<typeof CheckResult>;

export const StepStatus = z.enum(['passed', 'failed', 'skipped', 'inconclusive']);
export type StepStatus = z.infer<typeof StepStatus>;

export const Step = z.strictObject({
  name: NonEmpty,
  status: StepStatus,
  attempt: z.int().positive(),
  startedAt: Timestamp,
  durationMs: Count,
  note: z.string().optional(),
});
export type Step = z.infer<typeof Step>;

export const ScenarioRef = z.strictObject({ id: NonEmpty, reason: NonEmpty });
export type ScenarioRef = z.infer<typeof ScenarioRef>;

export const Coverage = z.strictObject({
  scenariosRun: z.array(z.string()),
  scenariosSkipped: z.array(ScenarioRef),
  capsReached: z.array(z.string()),
});
export type Coverage = z.infer<typeof Coverage>;
export const SkillRef = z.strictObject({
  name: NonEmpty,
  source: z.enum(['project', 'vendored', 'drafted']),
  reason: NonEmpty,
});
export type SkillRef = z.infer<typeof SkillRef>;

export const Budget = z.strictObject({
  timeMs: z.int().positive(),
  maxAttempts: z.int().positive(),
  maxFollowUps: Count,
});
export type Budget = z.infer<typeof Budget>;

export const PageType = z.enum(['store', 'article', 'app', 'docs', 'landing', 'form', 'error', 'unknown']);
export type PageType = z.infer<typeof PageType>;

/** Whether the HTML arrives with its content (server) or scripts build it in the browser (client). */
export const Rendering = z.enum(['server', 'client', 'unknown']);
export type Rendering = z.infer<typeof Rendering>;

/** What reconnaissance counted on the page, and the requests of its load. */
export const Inventory = z.strictObject({
  links: Count,
  buttons: Count,
  forms: Count,
  fields: Count,
  images: Count,
  iframes: Count,
  videos: Count,
  headings: Count,
  requests: Count,
  thirdPartyRequests: Count,
});
export type Inventory = z.infer<typeof Inventory>;

/**
 * The page's languages as BCP 47 tags (docs/SCENARIOS.md, Language). The
 * declared and the read language are kept apart: when they differ, the page
 * fails WCAG 2.2 SC 3.1.1, and either one can load a skill.
 */
export const PageLanguage = z.strictObject({
  /** The root element's `lang` attribute, canonical, such as `pt-BR`; absent when missing or not a valid tag. */
  declared: z.string().optional(),
  /** The primary language of the visible text, such as `pt`, when its common words say so clearly. */
  text: z.string().optional(),
  /** Languages of the alternate versions linked with `hreflang`, without `x-default`. */
  alternates: z.array(z.string()),
});
export type PageLanguage = z.infer<typeof PageLanguage>;

/** Why reconnaissance concluded something: `subject` such as `page-type` or `technology:Next.js`. */
export const ProfileEvidence = z.strictObject({ subject: NonEmpty, signal: NonEmpty });
export type ProfileEvidence = z.infer<typeof ProfileEvidence>;

/** What reconnaissance learned about the page (ADR-0009, section 1), each conclusion with its evidence. */
export const SiteProfile = z.strictObject({
  url: NonEmpty,
  finalUrl: NonEmpty,
  /** URLs the request went through before `finalUrl`, oldest first. */
  redirects: z.array(NonEmpty),
  status: z.int().optional(),
  pageType: PageType,
  rendering: Rendering,
  language: PageLanguage,
  technologies: z.array(z.string()),
  features: z.array(z.string()),
  inventory: Inventory,
  evidence: z.array(ProfileEvidence),
  blocked: z.strictObject({ kind: NonEmpty, reason: NonEmpty }).optional(),
});
export type SiteProfile = z.infer<typeof SiteProfile>;

/** Roles a journey step may point at: interface controls, never links or form fields (ADR-0009, section 5). */
export const JOURNEY_ROLES = [
  'button',
  'tab',
  'menuitem',
  'switch',
  'checkbox',
  'option',
  'treeitem',
] as const;
const Target = { role: z.enum(JOURNEY_ROLES), name: z.string().min(1).max(80) };

/** One step of a journey, from the safe action vocabulary (ADR-0009, section 5). Typing is not one of them. */
export const JourneyStep = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('click'), ...Target }),
  z.strictObject({ action: z.literal('hover'), ...Target }),
  z.strictObject({ action: z.literal('scroll'), deltaY: z.int().min(-5000).max(5000) }),
  z.strictObject({ action: z.literal('escape') }),
  z.strictObject({ action: z.literal('resize'), width: z.int().min(320).max(1920) }),
  z.strictObject({ action: z.literal('wait'), ms: z.int().min(100).max(3000) }),
]);
export type JourneyStep = z.infer<typeof JourneyStep>;

/** Steps per journey: the interactions a scenario may have (ADR-0009, section 8). */
export const MAX_JOURNEY_STEPS = 20;

/** A journey the lead composed with Claude (ADR-0031): the console agent runs it and watches for errors. */
export const Journey = z.strictObject({
  id: z
    .string()
    .regex(/^journey\.[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(64),
  reason: z.string().min(1).max(200),
  steps: z.array(JourneyStep).min(1).max(MAX_JOURNEY_STEPS),
});
export type Journey = z.infer<typeof Journey>;

export const AgentBrief = z.strictObject({
  agentId: SpecialistId,
  objective: NonEmpty,
  scenarios: z.array(ScenarioRef),
  techniques: z.array(z.string()),
  skills: z.array(SkillRef),
  /** Journeys the lead composed for this agent, validated by code (ADR-0031). */
  journeys: z.array(Journey).optional(),
  expectedOutput: NonEmpty,
  budget: Budget,
  profile: SiteProfile,
});
export type AgentBrief = z.infer<typeof AgentBrief>;

export const ResultStatus = z.enum(['passed', 'issues', 'inconclusive', 'failed']);
export type ResultStatus = z.infer<typeof ResultStatus>;

function hasReasonWhenNeeded(r: { status: string; reason?: string | undefined }): boolean {
  return (r.status !== 'inconclusive' && r.status !== 'failed') || Boolean(r.reason?.trim());
}

/** An agent's Claude spending in one run (ADR-0014): tokens, cost, and how its calls ended. */
export const LlmUsage = z.strictObject({
  calls: Count,
  /** Uncached input tokens. */
  inputTokens: Count,
  outputTokens: Count,
  cacheReadTokens: Count,
  cacheWriteTokens: Count,
  costUsd: z.number().nonnegative(),
  /** Calls rerun on the role's escalation model. */
  escalations: Count,
  /** Calls the model declined; their findings stay as code produced them. */
  refusals: Count,
});
export type LlmUsage = z.infer<typeof LlmUsage>;

/** What an agent reports about its own work. Its output and its result share these fields. */
const ReportedWork = {
  /** Why the result is inconclusive or failed. Required for those statuses. */
  reason: z.string().optional(),
  findings: z.array(Finding),
  metrics: z.record(z.string(), z.number()),
  coverage: Coverage,
  llm: LlmUsage.optional(),
};

/** What an agent's own code returns; the orchestrator adds timing, attempts and steps. */
export const AgentOutput = z
  .strictObject({ status: z.enum(['passed', 'issues', 'inconclusive']), ...ReportedWork })
  .refine(hasReasonWhenNeeded, { error: 'an inconclusive result needs a reason', path: ['reason'] });

/** An agent's output as the report shows it, with what the orchestrator measured. */
export const AgentResult = z
  .strictObject({
    agentId: SpecialistId,
    status: ResultStatus,
    ...ReportedWork,
    startedAt: Timestamp,
    durationMs: Count,
    attempts: z.int().positive(),
    steps: z.array(Step),
    /** The agent's check results, one per check and device (ADR-0019). */
    checks: z.array(CheckResult),
  })
  .refine(hasReasonWhenNeeded, {
    error: 'an inconclusive or failed result needs a reason',
    path: ['reason'],
  });
export type AgentResult = z.infer<typeof AgentResult>;
export type AgentOutput = z.infer<typeof AgentOutput>;

export const Observation = z.strictObject({
  id: NonEmpty,
  /** Dotted type, such as `network.request.failed` or `console.error`. */
  type: z.string().regex(/^[a-z]+(\.[a-z-]+)+$/),
  source: AgentId,
  data: z.unknown(),
  at: Timestamp,
});
export type Observation = z.infer<typeof Observation>;

/**
 * What blocked an agent, so the lead answers with the matching directive
 * (agents/lead.md, Supervise) instead of reading free text.
 */
export const HelpKind = z.enum([
  /** A dialog or banner covers what the agent needs. */
  'overlay',
  /** The page never settles: the network or the DOM keeps changing. */
  'unsettled',
  /** An element disappeared or was re-rendered between two steps. */
  'detached',
  /** The same step failed twice in one browser context. */
  'repeated-failure',
  /** The site blocked or slowed the run: a bot challenge, HTTP 429 or 503. */
  'blocked',
  /** The agent's own budget ran out before it finished. */
  'budget',
  'other',
]);
export type HelpKind = z.infer<typeof HelpKind>;

export const HelpRequest = z.strictObject({
  agentId: SpecialistId,
  reason: NonEmpty,
  attempt: z.int().positive(),
  kind: HelpKind.optional(),
  /** The scenario the agent was running, so a dead end skips it, not the whole agent. */
  scenarioId: z.string().optional(),
  /** Attempts the agent has left after this one: a retry needs at least one. */
  attemptsLeft: z.int().nonnegative().optional(),
  /** Check results the agent already reported, which a partial result keeps. */
  checksReported: z.int().nonnegative().optional(),
});
export type HelpRequest = z.infer<typeof HelpRequest>;

export const DirectiveAction = z.enum([
  'retry-alternative',
  'skip-scenario',
  'accept-partial',
  'mark-inconclusive',
]);
export type DirectiveAction = z.infer<typeof DirectiveAction>;

export const Directive = z.strictObject({
  agentId: SpecialistId,
  action: DirectiveAction,
  reason: NonEmpty,
  /** For retry-alternative: the strategy to use, such as `longer-readiness`. */
  strategy: z.string().optional(),
  /** For skip-scenario: the scenario to skip. */
  scenarioId: z.string().optional(),
});
export type Directive = z.infer<typeof Directive>;
