/**
 * Where a run happened, so its results can be reproduced and compared
 * (ISO/IEC/IEEE 29119-3, test environment). A different browser build or
 * operating system can change rendering, timing and what a page sends.
 * Nothing here identifies the user: no host name, user name or path.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { arch, platform, release } from 'node:os';
import { z } from 'zod';
import type { RunEnvironment } from '../schemas/report.ts';

const Manifest = z.object({ version: z.string().min(1) });

/** The engine's own manifest: `package.json` sits two levels up from both `src/report` and `dist/report`. */
const ENGINE_VERSION = Manifest.parse(
  JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')),
).version;

const PLAYWRIGHT_VERSION = Manifest.parse(createRequire(import.meta.url)('playwright/package.json')).version;

/** The run's environment; `browsers` has the version of each browser engine the run opened. */
export function runEnvironment(browsers: Readonly<Record<string, string>> = {}): RunEnvironment {
  return {
    engine: ENGINE_VERSION,
    node: process.versions.node,
    os: `${platform()} ${release()} ${arch()}`,
    playwright: PLAYWRIGHT_VERSION,
    browsers: { ...browsers },
  };
}
