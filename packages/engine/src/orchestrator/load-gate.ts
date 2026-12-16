/**
 * The lead's gate before a load test (ADR-0004). A load test is off unless the
 * run asks for it, and runs only when:
 *
 * 1. the page's origin is local, with local targets allowed, or verified by
 *    the ownership file (safety/ownership.ts);
 * 2. the user confirmed a summary of it: target, steps, duration and ceilings.
 *
 * The lead asks before the plan, so waiting for the user costs no agent's time
 * budget, and the plan includes performance.load-test only when the gate
 * opens. The performance agent's budget then grows by the ramp's length.
 */
import { clampLimits } from '../analyzers/performance-load.ts';
import { LoadTest, type RunLoadStep } from '../capture/load.ts';
import { abortable } from '../core/abortable.ts';
import {
  PROOF_TIMEOUT_MS,
  verifyOwnership,
  type FetchProof,
  type OwnershipRequest,
} from '../safety/ownership.ts';
import type { Lookup } from '../safety/url-intake.ts';
import type { Budget } from '../schemas/contract.ts';
import type { LoadLimits, OwnershipMethod } from '../schemas/load.ts';

/** What the user confirms before the test starts. */
export interface LoadTestSummary {
  url: string;
  method: OwnershipMethod;
  /** Concurrent connections of each step. */
  steps: readonly number[];
  stepMs: number;
  /** The ramp's length if no step stops it. */
  durationMs: number;
  maxConnections: number;
  maxDurationMs: number;
}

/** Asks the user to confirm the summary; true to run the test. */
export type ConfirmLoadTest = (summary: LoadTestSummary) => Promise<boolean>;

export interface LoadDependencies {
  /** Runs one step of the ramp; Node's HTTP client by default (capture/load.ts). */
  step?: RunLoadStep;
  fetchProof?: FetchProof;
  /** Lower limits than the defaults, as a configuration or a test sets them. */
  limits?: Partial<LoadLimits>;
}

export interface LoadGateRequest extends OwnershipRequest {
  confirm: ConfirmLoadTest | undefined;
  signal: AbortSignal;
}

export interface LoadGateContext extends LoadDependencies {
  lookup?: Lookup | undefined;
  now?: () => number;
}

/** Time for the second ownership check and the last step's wind-down. */
export const LOAD_MARGIN_MS = PROOF_TIMEOUT_MS + 5_000;

/** Opens the gate, or says why it stays closed. */
export async function openLoadTest(
  { confirm, signal, ...request }: LoadGateRequest,
  { step, fetchProof, limits: config, lookup, now = Date.now }: LoadGateContext = {},
): Promise<LoadTest | { refused: string }> {
  const verify = (stop: AbortSignal) => verifyOwnership(request, { lookup, fetchProof, now, signal: stop });
  const ownership = await verify(signal);
  if ('reason' in ownership) return { refused: ownership.reason };
  if (!confirm) return { refused: 'nothing asked the user to confirm it' };
  const limits = clampLimits(config);
  const summary: LoadTestSummary = {
    url: request.url.href,
    method: ownership.method,
    steps: limits.steps,
    stepMs: limits.stepMs,
    durationMs: limits.steps.length * limits.stepMs,
    maxConnections: limits.maxConnections,
    maxDurationMs: limits.maxDurationMs,
  };
  const confirmed = await abortable(confirm(summary), signal, () => new Error('the run stopped'));
  if (!confirmed) return { refused: 'the user did not confirm it' };
  return new LoadTest({ url: request.url, limits, ownership, verify, ...(step ? { step } : {}), now });
}

/** The performance agent's budget with room for the ramp. */
export function withLoadTime(budget: Budget, limits: LoadLimits): Budget {
  return { ...budget, timeMs: budget.timeMs + limits.steps.length * limits.stepMs + LOAD_MARGIN_MS };
}
