/**
 * The load test's I/O (ADR-0004, ADR-0027). Each step opens its connections
 * with Node's own HTTP client: every connection sends a GET, waits for the
 * whole response, and sends the next, until the step's time is up. Requests
 * name the tool in their User-Agent and connect only to the addresses the
 * ownership check approved, so a DNS change cannot point the load elsewhere.
 *
 * A run holds one LoadTest: it checks ownership again right before the ramp,
 * and runs at most once, so a retried attempt of the agent never loads the
 * target a second time.
 */
import http from 'node:http';
import https from 'node:https';
import { TOOL_TAG } from '../browser/browser-pool.ts';
import { pinnedLookup } from '../safety/egress-proxy.ts';
import { isFresh, type Ownership } from '../safety/ownership.ts';
import type { LoadLimits, LoadRun, StepSamples } from '../schemas/load.ts';

export interface StepRequest {
  url: URL;
  /** The addresses the ownership check approved. */
  addresses: string[];
  connections: number;
  durationMs: number;
  signal: AbortSignal;
  /** Ends the step at once, such as when errors pile up; checked after every response. */
  stopEarly?: ((samples: StepSamples) => boolean) | undefined;
}

/** Runs one step of the ramp; injectable for tests. */
export type RunLoadStep = (request: StepRequest) => Promise<StepSamples>;

export const runLoadStep: RunLoadStep = async ({
  url,
  addresses,
  connections,
  durationMs,
  signal,
  stopEarly,
}) => {
  const client = url.protocol === 'https:' ? https : http;
  const agent = new client.Agent({ keepAlive: true, maxSockets: connections });
  const early = new AbortController();
  const stop = AbortSignal.any([signal, AbortSignal.timeout(durationMs), early.signal]);
  const samples: StepSamples = { connections, durationMs: 0, latenciesMs: [], statuses: {}, errors: 0 };
  const options = {
    agent,
    signal: stop,
    lookup: pinnedLookup(addresses),
    headers: { 'user-agent': TOOL_TAG },
  };
  const started = performance.now();
  const send = () =>
    new Promise<void>((resolve) => {
      const sent = performance.now();
      let settled = false;
      const settle = (status: number | undefined) => {
        if (settled) return;
        settled = true;
        // A request cut short by the end of the step is not counted: the server did nothing wrong.
        if (status !== undefined) {
          samples.latenciesMs.push(performance.now() - sent);
          samples.statuses[String(status)] = (samples.statuses[String(status)] ?? 0) + 1;
        } else if (!stop.aborted) samples.errors++;
        if (stopEarly?.(samples)) early.abort();
        resolve();
      };
      const request = client.get(url, options, (response) => {
        response.on('end', () => {
          settle(response.statusCode ?? 0);
        });
        response.on('error', () => {
          settle(undefined);
        });
        response.resume();
      });
      request.on('error', () => {
        settle(undefined);
      });
    });
  const connection = async () => {
    while (!stop.aborted) await send();
  };
  try {
    await Promise.all(Array.from({ length: connections }, connection));
  } finally {
    agent.destroy();
  }
  signal.throwIfAborted();
  return { ...samples, durationMs: performance.now() - started };
};

/** Runs one step at the given concurrency on the approved addresses. */
export type Step = (connections: number, stopEarly?: StepRequest['stopEarly']) => Promise<StepSamples>;

/** What a load test came to: its run, or why it was refused right before it started. */
export type LoadOutcome = { run: LoadRun } | { refused: string };

export interface LoadTestOptions {
  url: URL;
  limits: LoadLimits;
  ownership: Ownership;
  /** Verifies ownership again (verifyOwnership with the run's request). */
  verify: (signal: AbortSignal) => Promise<Ownership | { reason: string }>;
  step?: RunLoadStep;
  now?: () => number;
}

export class LoadTest {
  readonly url: URL;
  readonly limits: LoadLimits;
  readonly #options: LoadTestOptions;
  #outcome: Promise<LoadOutcome> | undefined;

  constructor(options: LoadTestOptions) {
    this.url = options.url;
    this.limits = options.limits;
    this.#options = options;
  }

  /**
   * Checks ownership again, then runs the ramp. Only the first call runs:
   * later ones get its outcome, so the target never takes the load twice.
   */
  run(
    ramp: (step: Step, ownership: Ownership) => Promise<LoadRun>,
    signal: AbortSignal,
  ): Promise<LoadOutcome> {
    this.#outcome ??= this.#test(ramp, signal);
    return this.#outcome;
  }

  async #test(
    ramp: (step: Step, ownership: Ownership) => Promise<LoadRun>,
    signal: AbortSignal,
  ): Promise<LoadOutcome> {
    const { url, limits, ownership, verify, step = runLoadStep, now = Date.now } = this.#options;
    if (!isFresh(ownership, now())) return { refused: 'the verification is more than 24 hours old' };
    const again = await verify(signal);
    if ('reason' in again) return { refused: `the target is no longer verified: ${again.reason}` };
    const { addresses } = again;
    const stepAt: Step = (connections, stopEarly) =>
      step({ url, addresses, connections, durationMs: limits.stepMs, signal, stopEarly });
    return { run: await ramp(stepAt, again) };
  }
}
