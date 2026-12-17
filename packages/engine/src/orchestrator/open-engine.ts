/**
 * The engine's real dependencies for one run: a browser pool behind its egress
 * proxy (ADR-0016), reconnaissance, captures, live sessions, the Lighthouse
 * lab and the six specialists. Tests inject fakes into runValidation instead;
 * the server and the command line open this.
 */
import { BrowserPool } from '../browser/browser-pool.ts';
import { createCapturer, createDriver } from '../capture/captures.ts';
import { createLab } from '../capture/lab.ts';
import type { SendMessage } from '../claude/transport.ts';
import { createReconnaissance } from '../profile/reconnaissance.ts';
import { consoleAgent } from '../specialists/console.ts';
import { domAgent } from '../specialists/dom.ts';
import { networkAgent } from '../specialists/network.ts';
import { performanceAgent } from '../specialists/performance.ts';
import { responsiveAgent } from '../specialists/responsive.ts';
import { visualAgent } from '../specialists/visual.ts';
import type { EngineDependencies } from './run-validation.ts';

export const SPECIALISTS = [
  visualAgent,
  responsiveAgent,
  domAgent,
  consoleAgent,
  networkAgent,
  performanceAgent,
];

export interface EngineOptions {
  /** Lets the run reach loopback and private addresses; for local development only (ADR-0010). */
  allowLocal: boolean;
  /** Sends requests to Claude; without it the run makes no paid call (ADR-0002). */
  claude?: SendMessage;
}

export interface OpenEngine {
  deps: EngineDependencies;
  /** Closes the browsers and the egress proxy. */
  close(): Promise<void>;
}

export async function openEngine({ allowLocal, claude }: EngineOptions): Promise<OpenEngine> {
  const pool = await BrowserPool.start({ allowLocal });
  const deps: EngineDependencies = {
    agents: SPECIALISTS,
    recon: createReconnaissance(pool),
    capture: createCapturer(pool),
    drive: createDriver(pool),
    lab: createLab(pool),
    browserVersions: () => pool.versions(),
    ...(claude ? { claude } : {}),
  };
  return { deps, close: () => pool.close() };
}
