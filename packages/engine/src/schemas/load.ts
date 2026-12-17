/**
 * The load test's shapes (ADR-0004, ADR-0027): its limits, what one step of
 * the ramp measured, and the whole run as the report records it.
 */

/** The ramp and its ceilings. A configuration can lower each one, never raise it. */
export interface LoadLimits {
  /** Concurrent connections of each step, in order. The first, a single connection, is the baseline. */
  steps: readonly number[];
  stepMs: number;
  maxConnections: number;
  maxDurationMs: number;
}

/** What one step sent and received, before it is summarized. */
export interface StepSamples {
  connections: number;
  /** How long the step actually ran. */
  durationMs: number;
  /** One latency per response, in milliseconds. */
  latenciesMs: number[];
  /** Responses by status code, such as `{ "200": 120, "503": 4 }`. */
  statuses: Record<string, number>;
  /** Requests that got no response: refused or reset connections. */
  errors: number;
}

/** One step of the ramp, summarized. */
export interface LoadStep {
  connections: number;
  durationMs: number;
  /** Responses and connection errors. */
  requests: number;
  /** Connection errors and responses with a status of 400 or more, over `requests`; 1 when nothing answered. */
  errorRate: number;
  statuses: Record<string, number>;
  errors: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  /** Requests per second. */
  throughput: number;
}

/** How the user proved control of the target (ADR-0004). */
export type OwnershipMethod = 'local' | 'file';

/** Why the ramp ended. */
export type LoadStop =
  | { kind: 'completed' }
  /** The safety stop: `step` is the index of the step that degraded, the knee. */
  | { kind: 'safety'; step: number; reason: string };

export interface LoadRun {
  url: string;
  method: OwnershipMethod;
  verifiedAt: number;
  limits: LoadLimits;
  steps: LoadStep[];
  stop: LoadStop;
}
