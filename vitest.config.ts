import { availableParallelism, freemem } from 'node:os';
import { defineConfig } from 'vitest/config';

/**
 * The engine's tests drive real Chromium and WebKit: measured on Windows 11,
 * a worker took about 600 MB. Workers are sized to the memory free when the
 * run starts, leaving 1 GB to the rest of the machine, so the suite never
 * pushes it into swapping: the engine applies the same rule to its own work
 * (ADR-0020).
 *
 * On a developer's machine one core stays free for the person using it. A CI
 * runner is dedicated to the job, so there every core works: a private
 * repository's runner has two, and one worker alone ran the suite past the
 * job's time limit (stages 9b to 9e).
 */
const MB_PER_WORKER = 640;
const RESERVED_MB = 1024;
const ci = process.env.CI === 'true';
const freeMb = freemem() / 2 ** 20;
const cores = availableParallelism() - (ci ? 0 : 1);
const maxWorkers = Math.max(1, Math.min(cores, Math.floor((freeMb - RESERVED_MB) / MB_PER_WORKER)));
if (ci)
  console.info(
    `vitest: ${String(maxWorkers)} workers (${String(availableParallelism())} cores, ${String(Math.round(freeMb))} MB free)`,
  );

export default defineConfig({
  test: {
    maxWorkers,
    projects: ['packages/engine', 'apps/server', 'apps/web', 'scripts'],
  },
});
