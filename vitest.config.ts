import { availableParallelism, freemem } from 'node:os';
import { defineConfig } from 'vitest/config';

/**
 * The engine's tests drive real Chromium and WebKit: measured on Windows 11,
 * a worker took about 600 MB. Workers are sized to the
 * memory free when the run starts, leaving 1 GB to the rest of the machine,
 * so the suite never pushes it into swapping: the engine applies the same
 * rule to its own work (ADR-0020). With memory to spare, Vitest's default
 * stands: one worker per core but one.
 */
const MB_PER_WORKER = 640;
const RESERVED_MB = 1024;
const freeMb = freemem() / 2 ** 20;
const maxWorkers = Math.max(
  1,
  Math.min(availableParallelism() - 1, Math.floor((freeMb - RESERVED_MB) / MB_PER_WORKER)),
);

export default defineConfig({
  test: {
    maxWorkers,
    projects: ['packages/engine', 'apps/server', 'apps/web', 'scripts'],
  },
});
