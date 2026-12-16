/**
 * Typed messages on the event bus (ADR-0008). The event log made of these
 * messages is the run's history: the live UI and the report's timeline both
 * come from it.
 */
import { z } from 'zod';
import {
  AgentBrief,
  AgentId,
  AgentResult,
  CheckResult,
  Directive,
  HelpRequest,
  Observation,
  ScenarioRef,
  SiteProfile,
  SpecialistId,
  Step,
} from './contract.ts';

/**
 * How an agent shares the machine (ADR-0015): `shared-load` agents observe one
 * page load and are dispatched first, `own-context` agents use their own
 * browser contexts, and an `exclusive` agent runs alone after all the others.
 */
export const Concurrency = z.enum(['shared-load', 'own-context', 'exclusive']);
export type Concurrency = z.infer<typeof Concurrency>;

export const PlannedAgent = z.strictObject({
  agentId: SpecialistId,
  concurrency: Concurrency,
  reason: z.string().min(1),
  /** The scenarios it runs, highest risk first, each with why (ADR-0009, section 3). */
  scenarios: z.array(ScenarioRef),
  /** The scenarios it skips, each with why: not applicable or out of budget. */
  skippedScenarios: z.array(ScenarioRef),
});
export type PlannedAgent = z.infer<typeof PlannedAgent>;

export const SkippedAgent = z.strictObject({ agentId: SpecialistId, reason: z.string().min(1) });

export const RunPlan = z.strictObject({
  /** Dispatch order. Agents start as soon as a slot is free, with no barrier between them. */
  agents: z.array(PlannedAgent),
  skipped: z.array(SkippedAgent),
});
export type RunPlan = z.infer<typeof RunPlan>;

/** How a run ended. `cancelled`: the user stopped it, or it reached its deadline; what finished is kept. */
export const RunStatus = z.enum(['completed', 'blocked', 'failed', 'cancelled']);
export type RunStatus = z.infer<typeof RunStatus>;

export const RunOptions = z.strictObject({
  allowLocal: z.boolean(),
  claude: z.boolean(),
  /** Asks for the load test, which runs only on a local or verified target the user confirms (ADR-0004). */
  loadTest: z.boolean().optional(),
  /** The token of the ownership file the user published on the origin (ADR-0004); it is public by design. */
  ownershipToken: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .optional(),
});
export type RunOptions = z.infer<typeof RunOptions>;

const payloads = {
  'run.started': z.strictObject({ url: z.string(), options: RunOptions }),
  'recon.completed': z.strictObject({ profile: SiteProfile }),
  'plan.created': z.strictObject({ plan: RunPlan }),
  'agent.brief': z.strictObject({ brief: AgentBrief }),
  'agent.step': z.strictObject({ agentId: AgentId, step: Step }),
  'board.observation': z.strictObject({ observation: Observation }),
  'agent.help': z.strictObject({ help: HelpRequest }),
  'lead.directive': z.strictObject({ directive: Directive }),
  'check.result': z.strictObject({ result: CheckResult }),
  'agent.result': z.strictObject({ result: AgentResult }),
  'run.completed': z.strictObject({
    status: RunStatus,
    reason: z.string().optional(),
  }),
} as const;

export type MessageType = keyof typeof payloads;
export const MESSAGE_TYPES = Object.keys(payloads) as MessageType[];
export type Payload<T extends MessageType> = z.infer<(typeof payloads)[T]>;

const envelope = {
  runId: z.string().min(1),
  seq: z.int().nonnegative(),
  at: z.iso.datetime(),
  sender: AgentId,
};

const event = <T extends MessageType>(type: T) =>
  z.strictObject({ ...envelope, type: z.literal(type), payload: payloads[type] });

/** One logged message: envelope plus a payload whose schema depends on the type. */
export const BusEvent = z.discriminatedUnion('type', [
  event('run.started'),
  event('recon.completed'),
  event('plan.created'),
  event('agent.brief'),
  event('agent.step'),
  event('board.observation'),
  event('agent.help'),
  event('lead.directive'),
  event('check.result'),
  event('agent.result'),
  event('run.completed'),
]);

export type BusEvent = {
  [T in MessageType]: {
    runId: string;
    seq: number;
    at: string;
    sender: AgentId;
    type: T;
    payload: Payload<T>;
  };
}[MessageType];

export function payloadSchema<T extends MessageType>(type: T): (typeof payloads)[T] {
  return payloads[type];
}
