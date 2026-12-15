/**
 * The browser pool (docs/ARCHITECTURE.md, engine/browser): launches Chromium
 * and WebKit once each, on demand, and gives every task its own context for a
 * device, within a bound on open contexts. Every browser goes through the
 * pool's egress proxy (ADR-0016), so none can run without it.
 */
import { chromium, webkit, type Browser, type BrowserContextOptions } from 'playwright';
import { abortable } from '../core/abortable.ts';
import { Semaphore } from '../core/semaphore.ts';
import { EgressProxy, type EgressProxyOptions, type Refusal } from '../safety/egress-proxy.ts';
import { MemoryGate, type MemoryGateOptions } from '../safety/memory-gate.ts';
import type { BrowserEngine, DeviceProfile } from './devices.ts';
import { BrowserSession } from './session.ts';

/** Appended to every user agent, so sites can tell the tool from a person (ADR-0010). */
export const TOOL_TAG =
  'agentic-site-validator (+https://github.com/andre-albuquerque-dev/agentic-site-validator)';

/** Open contexts at once: enough for the shared load and two own-context agents, light on memory. */
export const DEFAULT_MAX_CONTEXTS = 4;

export interface PoolOptions extends EgressProxyOptions {
  maxContexts?: number;
  /** How a new context waits for free memory; injectable for tests. */
  memory?: MemoryGateOptions;
}

const LAUNCHERS = { chromium, webkit } as const;

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('the session was aborted');

export function contextOptions(device: DeviceProfile): BrowserContextOptions {
  return {
    viewport: device.viewport,
    screen: device.screen,
    deviceScaleFactor: device.deviceScaleFactor,
    isMobile: device.isMobile,
    hasTouch: device.hasTouch,
    userAgent: `${device.userAgent} ${TOOL_TAG}`,
    // Service worker requests escape page-level interception; downloads and permissions stay off.
    serviceWorkers: 'block',
    acceptDownloads: false,
    permissions: [],
  };
}

export class BrowserPool {
  readonly #proxy: EgressProxy;
  readonly #slots: Semaphore;
  readonly #gate: MemoryGate;
  readonly #browsers = new Map<BrowserEngine, Promise<Browser>>();
  readonly #versions = new Map<BrowserEngine, string>();

  private constructor(proxy: EgressProxy, maxContexts: number, gate: MemoryGate) {
    this.#proxy = proxy;
    this.#slots = new Semaphore(maxContexts);
    this.#gate = gate;
  }

  static async start({
    maxContexts = DEFAULT_MAX_CONTEXTS,
    memory,
    ...proxyOptions
  }: PoolOptions = {}): Promise<BrowserPool> {
    return new BrowserPool(await EgressProxy.start(proxyOptions), maxContexts, new MemoryGate(memory));
  }

  /** Hosts the egress proxy refused, each with the reason and how many times. */
  get refusals(): readonly Refusal[] {
    return this.#proxy.refusals;
  }

  /** Every connection the egress proxy refused, including those past the list's limit. */
  get refusedCount(): number {
    return this.#proxy.refusedCount;
  }

  /** The version of each browser engine launched so far, for the report's environment. */
  versions(): Record<string, string> {
    return Object.fromEntries(this.#versions);
  }

  /** Launches the engines now, in parallel, so the first sessions do not wait for a launch. */
  async warmUp(...engines: BrowserEngine[]): Promise<void> {
    await Promise.all(engines.map((engine) => this.#browser(engine)));
  }

  /**
   * Opens a session for the device, runs `use`, and closes the context whatever
   * happens. A new context waits while the machine is short of free memory,
   * unless no other context is open (memory-gate.ts). When the signal aborts,
   * as when an agent's attempt runs out of time, `use` is abandoned and its
   * context closed at once, so a page that stopped responding never keeps a
   * slot from the next attempt.
   */
  withSession<T>(
    device: DeviceProfile,
    use: (session: BrowserSession) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const open = async (): Promise<T> => {
      const browser = await this.#browser(device.engine);
      const context = await browser.newContext(contextOptions(device));
      try {
        const work = BrowserSession.open(context, device).then(use);
        return await (signal ? abortable(work, signal, () => abortReason(signal)) : work);
      } finally {
        await context.close();
      }
    };
    return this.#slots.run(() => this.#gate.run(open, signal), signal);
  }

  async close(): Promise<void> {
    const launched = [...this.#browsers.values()];
    this.#browsers.clear();
    await Promise.allSettled(launched.map(async (browser) => (await browser).close()));
    await this.#proxy.close();
  }

  #browser(engine: BrowserEngine): Promise<Browser> {
    let browser = this.#browsers.get(engine);
    if (!browser) {
      browser = LAUNCHERS[engine].launch({ proxy: { server: this.#proxy.url } });
      // A failed launch is not cached, so the next session tries again.
      browser.then(
        (launched) => this.#versions.set(engine, launched.version()),
        () => this.#browsers.delete(engine),
      );
      this.#browsers.set(engine, browser);
    }
    return browser;
  }
}
