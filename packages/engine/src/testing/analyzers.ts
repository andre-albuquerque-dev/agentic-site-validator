/** Analyzers for the analyzer pool's tests. */
import { isMainThread } from 'node:worker_threads';

export function sum(values: number[]): { total: number; onMainThread: boolean } {
  return { total: values.reduce((a, b) => a + b, 0), onMainThread: isMainThread };
}

export function fail(): never {
  throw new Error('the analyzer broke');
}

/** Holds its thread busy for `ms`, as a long analysis would. */
export function spin(ms: number): number {
  const end = Date.now() + ms;
  let turns = 0;
  while (Date.now() < end) turns++;
  return turns;
}
