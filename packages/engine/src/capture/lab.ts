/**
 * Lab runs (ADR-0025): Lighthouse on one preset, in the pool's lab browser,
 * through the egress proxy, with the tool named in its User-Agent. Each run
 * is one load of the page, counted by politeness like a capture. Lighthouse is
 * imported on the first run, so a run without the performance agent never
 * loads it.
 */
import type { BrowserPool } from '../browser/browser-pool.ts';
import { TOOL_TAG } from '../browser/browser-pool.ts';
import { abortable } from '../core/abortable.ts';
import type { LabPreset, LabRun } from '../schemas/lab.ts';
import { summarize } from './lighthouse.ts';

export interface LabRequest {
  url: string;
  preset: LabPreset;
  signal: AbortSignal | undefined;
}

/** Runs Lighthouse once: injected, so a run without a browser has none. */
export type RunLab = (request: LabRequest) => Promise<LabRun>;

/** How long Lighthouse waits for the page to load before it reports what it has. */
export const LAB_LOAD_TIMEOUT_MS = 45_000;

export function createLab(pool: BrowserPool, now: () => number = Date.now): RunLab {
  return async ({ url, preset, signal }) => {
    const port = await pool.labPort();
    const [{ default: lighthouse }, { userAgents }, desktop] = await Promise.all([
      import('lighthouse'),
      import('lighthouse/core/config/constants.js'),
      import('lighthouse/core/config/desktop-config.js'),
    ]);
    const started = now();
    const flags = {
      port,
      logLevel: 'silent' as const,
      onlyCategories: ['performance'],
      // The back/forward cache audit navigates away and back: a page that cannot be restored
      // loads a second time. The agent does not use it, so it costs a load for nothing.
      skipAudits: ['bf-cache'],
      maxWaitForLoad: LAB_LOAD_TIMEOUT_MS,
      // The preset's own User-Agent, which names Lighthouse, with the tool's tag (ADR-0004).
      emulatedUserAgent: `${userAgents[preset]} ${TOOL_TAG}`,
    };
    const running = lighthouse(url, flags, preset === 'desktop' ? desktop.default : undefined);
    const result = await (signal
      ? abortable(running, signal, () => new Error('the lab run stopped'))
      : running);
    if (!result) throw new Error('Lighthouse returned no report');
    return summarize(result.lhr, preset, now() - started);
  };
}
