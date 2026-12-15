/**
 * Runs one analyzer in a worker thread (analyzer-pool.ts): imports its module,
 * calls the named export with the input and posts the result back. An error
 * reaches the pool through the worker's `error` event.
 */
import { parentPort, workerData } from 'node:worker_threads';

interface Job {
  module: string;
  name: string;
  input: unknown;
}

const { module, name, input } = workerData as Job;
const exports = (await import(module)) as Record<string, unknown>;
const analyzer = exports[name];
if (typeof analyzer !== 'function') throw new TypeError(`${module} has no analyzer named ${name}`);
parentPort?.postMessage(await (analyzer as (input: unknown) => unknown)(input));
